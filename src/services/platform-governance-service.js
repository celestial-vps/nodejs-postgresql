import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { AppError } from '../utils/errors.js';
import { PlatformGovernanceRepository } from '../repositories/platform-governance-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const migrationDirectory = fileURLToPath(new URL('../config/migrations/', import.meta.url));

export function createPlatformGovernanceService({ db, readFiles = readdir } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PlatformGovernanceRepository(db);
  async function listFeatureFlags(branchId) {
    return sqlRepository.listFeatureFlags({ branchId: branchId || null });
  }

  async function setFeatureFlag(input, userId) {
    const [row] = await sqlRepository.setFeatureFlag({ id: randomUUID(), ...input, notes: input.notes ?? null, userId });
    if (!row) throw new AppError(400, 'INVALID_BRANCH', 'Cabang tidak ditemukan');
    return row;
  }

  async function evaluateFeatureFlag({ branchId, featureKey }, userId) {
    const [flag] = await sqlRepository.evaluateFeatureFlag({ branchId, featureKey, userId });
    if (!flag || !flag.enabled) return { branchId, featureKey, enabled: false, rolloutPercent: flag?.rolloutPercent ?? 0 };
    const digest = createHash('sha256').update(`${branchId}:${featureKey}:${userId}`).digest();
    const bucket = digest.readUInt32BE(0) % 100;
    return { branchId, featureKey, enabled: bucket < flag.rolloutPercent, rolloutPercent: flag.rolloutPercent, bucket };
  }

  async function listCustomFields(entityType) {
    return sqlRepository.listCustomFields({ entityType: entityType || null });
  }

  async function createCustomField(input, userId) {
    const [field] = await sqlRepository.createCustomField({ id: randomUUID(), ...input, options: JSON.stringify(input.options), userId });
    return field;
  }

  async function getCustomValues(entityType, recordId, transaction) {
    const table = entityType === 'product' ? 'products' : 'customers';
    const [record] = await sqlRepository.getCustomValues2([table], { recordId }, transaction);
    if (!record) throw new AppError(404, 'RECORD_NOT_FOUND', 'Data tidak ditemukan');
    return sqlRepository.getCustomValues({ entityType, recordId }, transaction);
  }

  async function setCustomValues(entityType, recordId, values, userId) {
    const table = entityType === 'product' ? 'products' : 'customers';
    return transactionManager.run(async (transaction) => {
      const [record] = await sqlRepository.setCustomValues2([table], { recordId }, transaction);
      if (!record) throw new AppError(404, 'RECORD_NOT_FOUND', 'Data tidak ditemukan');
      const definitions = await sqlRepository.setCustomValues({ entityType }, transaction);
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
        await sqlRepository.statement({ fieldId: field.id, recordId, value: JSON.stringify(value), userId }, transaction);
      }
      return getCustomValues(entityType, recordId, transaction);
    });
  }

  async function schemaDrift() {
    const files = (await readFiles(migrationDirectory)).filter((name) => /^\d{3}-.*\.sql$/.test(name)).map((name) => name.replace(/\.sql$/, '')).sort();
    const appliedRows = await sqlRepository.files();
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
