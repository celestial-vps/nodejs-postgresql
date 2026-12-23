import { sequelize } from '../config/database.js';
import { InventoryOperationRequest } from '../config/models.js';

/** Idempotency records of offline inventory operations (one row per operation and client key). */
export class InventoryOperationRequestRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Inserts the key; returns false when it already existed. findOrCreate inserts inside a savepoint, so a concurrent
   * insert of the same key ends as "already existed" without aborting the caller's transaction.
   */
  async claim({ operation, idempotencyKey, requestHash }, transaction) {
    const [, created] = await InventoryOperationRequest.findOrCreate({
      where: { operation, idempotencyKey },
      defaults: { requestHash },
      transaction
    });
    return created;
  }
  /** The stored request hash and resulting entity, locked for the transaction. */
  async findForUpdate({ operation, idempotencyKey }, transaction) {
    return InventoryOperationRequest.findOne({
      attributes: ['requestHash', 'entityId'],
      where: { operation, idempotencyKey },
      lock: true,
      raw: true,
      transaction
    });
  }
  setEntity({ operation, idempotencyKey, entityId }, transaction) {
    return InventoryOperationRequest.update({ entityId }, { where: { operation, idempotencyKey }, transaction });
  }
}
