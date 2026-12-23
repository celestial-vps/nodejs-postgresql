import { createHash } from 'node:crypto';
import { InventoryOperationRequestRepository } from '../repositories/inventory-operation-request-repository.js';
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
  const requests = new InventoryOperationRequestRepository(db);
  if (await requests.claim({ operation, idempotencyKey, requestHash }, transaction)) return { replay: false, idempotencyKey };
  const existing = await requests.findForUpdate({ operation, idempotencyKey }, transaction);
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
  await new InventoryOperationRequestRepository(db).setEntity({ operation, idempotencyKey, entityId }, transaction);
}
