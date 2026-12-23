import assert from 'node:assert/strict';
import test from 'node:test';
import { beginInventoryOperation, completeInventoryOperation } from '../src/utils/inventory-idempotency.js';
import { stubInventoryOperationRequests } from './support/model-stubs.js';

const db = { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } };

test('inventory operation retries replay the committed entity for an identical request', async (t) => {
  await stubInventoryOperationRequests(t);
  const transaction = {};
  const request = { locationId: 'location-1', lines: [{ itemId: 'item-1', quantity: 2 }] };
  const first = await beginInventoryOperation(db, transaction, 'stocktake', 'key-1', request);
  assert.deepEqual(first, { replay: false, idempotencyKey: 'key-1' });
  await completeInventoryOperation(db, transaction, 'stocktake', 'key-1', 'stocktake-1');
  assert.deepEqual(
    await beginInventoryOperation(db, transaction, 'stocktake', 'key-1', request),
    { replay: true, entityId: 'stocktake-1' },
  );
});
test('inventory operation keys cannot be reused for a different request', async (t) => {
  await stubInventoryOperationRequests(t);
  const transaction = {};
  await beginInventoryOperation(db, transaction, 'stocktake', 'key-1', { locationId: 'location-1' });
  await completeInventoryOperation(db, transaction, 'stocktake', 'key-1', 'stocktake-1');
  await assert.rejects(
    beginInventoryOperation(db, transaction, 'stocktake', 'key-1', { locationId: 'location-2' }),
    { code: 'IDEMPOTENCY_KEY_REUSED', status: 409 },
  );
});
test('inventory operation without a key remains backward compatible', async (t) => {
  const operations = await stubInventoryOperationRequests(t);
  assert.deepEqual(await beginInventoryOperation(db, {}, 'stocktake', undefined, {}), { replay: false });
  assert.equal(operations.size, 0);
});
