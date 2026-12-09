import assert from 'node:assert/strict';
import test from 'node:test';
import { beginInventoryOperation, completeInventoryOperation } from '../src/utils/inventory-idempotency.js';

function createDatabase() {
  const operations = new Map();
  return {
    operations,
    async query(sql, { replacements }) {
      const key = `${replacements.operation}:${replacements.idempotencyKey}`;
      if (sql.includes('INSERT INTO inventory_operation_requests')) {
        if (operations.has(key)) return [];
        operations.set(key, { requestHash: replacements.requestHash, entityId: null });
        return [{ idempotencyKey: replacements.idempotencyKey }];
      }
      if (sql.includes('SELECT request_hash')) {
        return [operations.get(key)].filter(Boolean);
      }
      if (sql.includes('UPDATE inventory_operation_requests')) {
        operations.get(key).entityId = replacements.entityId;
        return [];
      }
      throw new Error('Unexpected inventory idempotency query');
    }
  };
}

test('inventory operation retries replay the committed entity for an identical request', async () => {
  const db = createDatabase();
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

test('inventory operation keys cannot be reused for a different request', async () => {
  const db = createDatabase();
  const transaction = {};
  await beginInventoryOperation(db, transaction, 'stocktake', 'key-1', { locationId: 'location-1' });
  await completeInventoryOperation(db, transaction, 'stocktake', 'key-1', 'stocktake-1');

  await assert.rejects(
    beginInventoryOperation(db, transaction, 'stocktake', 'key-1', { locationId: 'location-2' }),
    { code: 'IDEMPOTENCY_KEY_REUSED', status: 409 },
  );
});

test('inventory operation without a key remains backward compatible', async () => {
  const db = createDatabase();
  assert.deepEqual(await beginInventoryOperation(db, {}, 'stocktake', undefined, {}), { replay: false });
  assert.equal(db.operations.size, 0);
});
