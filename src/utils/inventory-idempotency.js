import { createHash } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { AppError } from './errors.js';

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function inventoryRequestHash(payload) {
  return createHash('sha256').update(JSON.stringify(stableValue(payload))).digest('hex');
}

export async function beginInventoryOperation(db, transaction, operation, idempotencyKey, payload) {
  if (!idempotencyKey) return { replay: false };
  const requestHash = inventoryRequestHash(payload);
  const inserted = await db.query(`
    INSERT INTO inventory_operation_requests (operation, idempotency_key, request_hash)
    VALUES (:operation, :idempotencyKey, :requestHash)
    ON CONFLICT (operation, idempotency_key) DO NOTHING
    RETURNING idempotency_key
  `, {
    replacements: { operation, idempotencyKey, requestHash },
    transaction,
    type: QueryTypes.SELECT
  });
  if (inserted.length) return { replay: false, idempotencyKey };

  const [existing] = await db.query(`
    SELECT request_hash AS "requestHash", entity_id AS "entityId"
    FROM inventory_operation_requests
    WHERE operation = :operation AND idempotency_key = :idempotencyKey
    FOR UPDATE
  `, {
    replacements: { operation, idempotencyKey },
    transaction,
    type: QueryTypes.SELECT
  });
  if (!existing || existing.requestHash !== requestHash) {
    throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Kunci sinkronisasi sudah digunakan untuk permintaan berbeda');
  }
  if (!existing.entityId) {
    throw new AppError(409, 'IDEMPOTENT_OPERATION_INCOMPLETE', 'Permintaan sebelumnya belum selesai; sinkronkan kembali beberapa saat lagi');
  }
  return { replay: true, entityId: existing.entityId };
}

export async function completeInventoryOperation(db, transaction, operation, idempotencyKey, entityId) {
  if (!idempotencyKey) return;
  await db.query(`
    UPDATE inventory_operation_requests
    SET entity_id = :entityId
    WHERE operation = :operation AND idempotency_key = :idempotencyKey
  `, {
    replacements: { operation, idempotencyKey, entityId },
    transaction
  });
}
