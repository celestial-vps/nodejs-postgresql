import test from 'node:test';
import assert from 'node:assert/strict';
import { Product } from '../src/config/models.js';
import { createCustomerEngagementService } from '../src/services/customer-engagement-service.js';

const A = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const B = '7a9b8c6d-1e2f-4a3b-9c8d-7e6f5a4b3c2d';

/** The active-product check reads the Product model; everything about pairs goes through the repository. */
const db = { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } };
test.beforeEach((t) => { t.mock.method(Product, 'findAll', async () => [{ id: 'p', name: 'Produk' }]); });

function fakeRepository(pairs = []) {
  const calls = { created: [], updated: [], removed: [] };
  return {
    calls,
    async listForProduct(productId) { return pairs.filter((pair) => pair.productId === productId || pair.compatibleProductId === productId); },
    async findPair(x, y) {
      return pairs.find((pair) => (pair.productId === x && pair.compatibleProductId === y) || (pair.productId === y && pair.compatibleProductId === x)) ?? null;
    },
    async create(values) { calls.created.push(values); const pair = { id: 'new-pair', ...values }; pairs.push(pair); return pair; },
    async updateNote(id, note) { calls.updated.push({ id, note }); const pair = pairs.find((item) => item.id === id); pair.note = note; return pair; },
    async remove(id) { calls.removed.push(id); const index = pairs.findIndex((item) => item.id === id); if (index < 0) return false; pairs.splice(index, 1); return true; },
  };
}

test('adding a pair that already exists in reverse updates that pair instead of creating a mirror', async () => {
  const repository = fakeRepository([{ id: 'pair-1', productId: B, compatibleProductId: A, note: 'lama' }]);
  const row = await createCustomerEngagementService(db, { compatibilityRepository: repository })
    .addCompatibility('admin-1', { productId: A, compatibleProductId: B, note: 'baru' });
  assert.deepEqual(row, { id: 'pair-1', productId: B, compatibleProductId: A, note: 'baru' });
  assert.equal(repository.calls.created.length, 0);
});

test('adding a new pair creates it with the admin as author and an empty note as null', async () => {
  const repository = fakeRepository();
  const row = await createCustomerEngagementService(db, { compatibilityRepository: repository })
    .addCompatibility('admin-1', { productId: A, compatibleProductId: B, note: '' });
  assert.deepEqual(repository.calls.created, [{ productId: A, compatibleProductId: B, note: null, createdBy: 'admin-1' }]);
  assert.equal(row.id, 'new-pair');
});

test('a concurrent insert of the same pair falls back to updating it', async () => {
  const repository = fakeRepository();
  const pairsInserted = [];
  repository.create = async () => {
    // Another request inserted the same pair between our lookup and our insert.
    pairsInserted.push({ id: 'race-pair', productId: A, compatibleProductId: B, note: null });
    const error = new Error('duplicate');
    error.name = 'SequelizeUniqueConstraintError';
    throw error;
  };
  repository.findPair = async () => pairsInserted[0] ?? null;
  repository.updateNote = async (id, note) => ({ ...pairsInserted[0], id, note });
  const row = await createCustomerEngagementService(db, { compatibilityRepository: repository })
    .addCompatibility('admin-1', { productId: A, compatibleProductId: B, note: 'catatan' });
  assert.deepEqual(row, { id: 'race-pair', productId: A, compatibleProductId: B, note: 'catatan' });
});

test('removing an unknown pair reports not found', async () => {
  const service = createCustomerEngagementService(db, { compatibilityRepository: fakeRepository() });
  await assert.rejects(service.removeCompatibility('missing'), { code: 'COMPATIBILITY_NOT_FOUND' });
});
