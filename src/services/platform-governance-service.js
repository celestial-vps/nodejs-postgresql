import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const migrationDirectory = fileURLToPath(new URL('../config/migrations/', import.meta.url));

export function createPlatformGovernanceService({ db = sequelize, readFiles = readdir } = {}) {
  async function listFeatureFlags(branchId) {
    return db.query(`SELECT f.id, f.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
      f.feature_key AS "featureKey", f.enabled, f.rollout_percent AS "rolloutPercent", f.notes, f.updated_at AS "updatedAt"
      FROM branch_feature_flags f JOIN store_branches b ON b.id = f.branch_id
      WHERE (CAST(:branchId AS uuid) IS NULL OR f.branch_id = :branchId) ORDER BY b.code, f.feature_key`, {
      replacements: { branchId: branchId || null }, type: QueryTypes.SELECT
    });
  }

  async function setFeatureFlag(input, userId) {
    const [row] = await db.query(`INSERT INTO branch_feature_flags
      (id, branch_id, feature_key, enabled, rollout_percent, notes, updated_by)
      VALUES (:id, :branchId, :featureKey, :enabled, :rolloutPercent, :notes, :userId)
      ON CONFLICT (branch_id, feature_key) DO UPDATE SET enabled = EXCLUDED.enabled,
        rollout_percent = EXCLUDED.rollout_percent, notes = EXCLUDED.notes,
        updated_by = EXCLUDED.updated_by, updated_at = now()
      RETURNING id, branch_id AS "branchId", feature_key AS "featureKey", enabled,
        rollout_percent AS "rolloutPercent", notes, updated_at AS "updatedAt"`, {
      replacements: { id: randomUUID(), ...input, notes: input.notes ?? null, userId }, type: QueryTypes.SELECT
    });
    if (!row) throw new AppError(400, 'INVALID_BRANCH', 'Cabang tidak ditemukan');
    return row;
  }

  async function evaluateFeatureFlag({ branchId, featureKey }, userId) {
    const [flag] = await db.query(`SELECT f.enabled, f.rollout_percent AS "rolloutPercent"
      FROM branch_feature_flags f
      JOIN user_branch_access a ON a.branch_id = f.branch_id AND a.user_id = :userId
      WHERE f.branch_id = :branchId AND f.feature_key = :featureKey`, {
      replacements: { branchId, featureKey, userId }, type: QueryTypes.SELECT
    });
    if (!flag || !flag.enabled) return { branchId, featureKey, enabled: false, rolloutPercent: flag?.rolloutPercent ?? 0 };
    const digest = createHash('sha256').update(`${branchId}:${featureKey}:${userId}`).digest();
    const bucket = digest.readUInt32BE(0) % 100;
    return { branchId, featureKey, enabled: bucket < flag.rolloutPercent, rolloutPercent: flag.rolloutPercent, bucket };
  }

  async function listCustomFields(entityType) {
    return db.query(`SELECT id, entity_type AS "entityType", field_key AS "fieldKey", label,
      field_type AS "fieldType", required, options, active, created_at AS "createdAt"
      FROM custom_field_definitions WHERE (CAST(:entityType AS varchar) IS NULL OR entity_type = :entityType)
      ORDER BY entity_type, label`, { replacements: { entityType: entityType || null }, type: QueryTypes.SELECT });
  }

  async function createCustomField(input, userId) {
    const [field] = await db.query(`INSERT INTO custom_field_definitions
      (id, entity_type, field_key, label, field_type, required, options, created_by)
      VALUES (:id, :entityType, :fieldKey, :label, :fieldType, :required, :options, :userId)
      RETURNING id, entity_type AS "entityType", field_key AS "fieldKey", label,
        field_type AS "fieldType", required, options, active`, {
      replacements: { id: randomUUID(), ...input, options: JSON.stringify(input.options), userId }, type: QueryTypes.SELECT
    });
    return field;
  }

  async function getCustomValues(entityType, recordId, transaction) {
    const table = entityType === 'product' ? 'products' : 'customers';
    const [record] = await db.query(`SELECT id FROM ${table} WHERE id = :recordId`, { replacements: { recordId }, type: QueryTypes.SELECT, transaction });
    if (!record) throw new AppError(404, 'RECORD_NOT_FOUND', 'Data tidak ditemukan');
    return db.query(`SELECT d.field_key AS "fieldKey", d.label, d.field_type AS "fieldType", v.value
      FROM custom_field_definitions d LEFT JOIN custom_field_values v ON v.field_id = d.id AND v.record_id = :recordId
      WHERE d.entity_type = :entityType AND d.active = true ORDER BY d.label`, {
      replacements: { entityType, recordId }, type: QueryTypes.SELECT, transaction
    });
  }

  async function setCustomValues(entityType, recordId, values, userId) {
    const table = entityType === 'product' ? 'products' : 'customers';
    return db.transaction(async (transaction) => {
      const [record] = await db.query(`SELECT id FROM ${table} WHERE id = :recordId FOR UPDATE`, {
        replacements: { recordId }, type: QueryTypes.SELECT, transaction
      });
      if (!record) throw new AppError(404, 'RECORD_NOT_FOUND', 'Data tidak ditemukan');
      const definitions = await db.query(`SELECT id, field_key, field_type, required, options
        FROM custom_field_definitions WHERE entity_type = :entityType AND active = true`, {
        replacements: { entityType }, type: QueryTypes.SELECT, transaction
      });
      const fields = new Map(definitions.map((field) => [field.field_key, field]));
      for (const field of definitions) {
        if (field.required && !Object.hasOwn(values, field.field_key)) {
          throw new AppError(400, 'REQUIRED_CUSTOM_FIELD', `Field ${field.field_key} wajib diisi`);
        }
      }
      for (const [fieldKey, value] of Object.entries(values)) {
        const field = fields.get(fieldKey);
        if (!field) throw new AppError(400, 'UNKNOWN_CUSTOM_FIELD', `Field ${fieldKey} tidak tersedia`);
        if (value === null && field.required) throw new AppError(400, 'REQUIRED_CUSTOM_FIELD', `Field ${fieldKey} wajib diisi`);
        if (value !== null && field.field_type === 'text' && (typeof value !== 'string' || value.length > 10000)) throw new AppError(400, 'INVALID_CUSTOM_FIELD_VALUE', `Field ${fieldKey} harus berupa teks maksimal 10.000 karakter`);
        if (value !== null && field.field_type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new AppError(400, 'INVALID_CUSTOM_FIELD_VALUE', `Field ${fieldKey} harus berupa angka`);
        if (value !== null && field.field_type === 'boolean' && typeof value !== 'boolean') throw new AppError(400, 'INVALID_CUSTOM_FIELD_VALUE', `Field ${fieldKey} harus berupa boolean`);
        if (value !== null && field.field_type === 'date' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) || new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value)) throw new AppError(400, 'INVALID_CUSTOM_FIELD_VALUE', `Field ${fieldKey} harus berupa tanggal ISO`);
        if (value !== null && field.field_type === 'select' && !field.options.includes(value)) throw new AppError(400, 'INVALID_CUSTOM_FIELD_VALUE', `Pilihan field ${fieldKey} tidak valid`);
        await db.query(`INSERT INTO custom_field_values (field_id, record_id, value, updated_by)
          VALUES (:fieldId, :recordId, CAST(:value AS jsonb), :userId)
          ON CONFLICT (field_id, record_id) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, {
          replacements: { fieldId: field.id, recordId, value: JSON.stringify(value), userId }, transaction
        });
      }
      return getCustomValues(entityType, recordId, transaction);
    });
  }

  async function schemaDrift() {
    const files = (await readFiles(migrationDirectory)).filter((name) => /^\d{3}-.*\.sql$/.test(name)).map((name) => name.replace(/\.sql$/, '')).sort();
    const appliedRows = await db.query('SELECT id FROM schema_migrations ORDER BY id', { type: QueryTypes.SELECT });
    const applied = appliedRows.map((row) => row.id);
    const fileSet = new Set(files);
    const appliedSet = new Set(applied);
    return {
      checkedAt: new Date().toISOString(),
      pending: files.filter((id) => !appliedSet.has(id)),
      appliedWithoutFile: applied.filter((id) => !fileSet.has(id)),
      fileCount: files.length, appliedCount: applied.length
    };
  }

  return { listFeatureFlags, setFeatureFlag, evaluateFeatureFlag, listCustomFields, createCustomField, getCustomValues, setCustomValues, schemaDrift };
}

export const platformGovernanceService = createPlatformGovernanceService();
