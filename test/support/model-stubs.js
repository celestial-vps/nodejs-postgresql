/**
 * Helpers for unit tests of services whose repositories use Sequelize models.
 * Stub model statics with `t.mock.method(Model, 'findAll', impl)`; node:test restores them after the test.
 */

/** Something shaped like a model instance, for stubs of Model.create / Model.update({ returning: true }). */
export function modelInstance(values) {
  return { ...values, get: () => ({ ...values }) };
}

/**
 * In-memory stand-in for the inventory_operation_requests idempotency table (InventoryOperationRequest model).
 * Returns the Map of "operation:key" -> { requestHash, entityId }.
 */
export async function stubInventoryOperationRequests(t) {
  const { InventoryOperationRequest } = await import('../../src/config/models.js');
  const operations = new Map();
  const keyOf = ({ operation, idempotencyKey }) => `${operation}:${idempotencyKey}`;
  t.mock.method(InventoryOperationRequest, 'findOrCreate', async ({ where, defaults }) => {
    const key = keyOf(where);
    if (operations.has(key)) return [operations.get(key), false];
    operations.set(key, { requestHash: defaults.requestHash, entityId: null });
    return [operations.get(key), true];
  });
  t.mock.method(InventoryOperationRequest, 'findOne', async ({ where }) => {
    const row = operations.get(keyOf(where));
    return row ? { ...row } : null;
  });
  t.mock.method(InventoryOperationRequest, 'update', async ({ entityId }, { where }) => {
    const row = operations.get(keyOf(where));
    if (!row) return [0];
    row.entityId = entityId;
    return [1];
  });
  return operations;
}

/** A transaction-capable fake db: runs the work with a marker transaction object. */
export function fakeTransactionalDb(query = async () => []) {
  const transaction = { id: 'test-transaction' };
  return { transaction: (work) => work(transaction), query, testTransaction: transaction };
}
