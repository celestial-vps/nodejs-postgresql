import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosRegisterService } from '../src/services/pos-register-service.js';
import { posRegisterSchemas } from '../src/dto/pos-register-schemas.js';
import {
  PosRegister, PosRegisterFavoriteCategory, PosRegisterFavoriteProduct, PosRegisterUserPreference, Product, ProductCategory
} from '../src/config/models.js';
import { modelInstance } from './support/model-stubs.js';

const unexpectedQuery = async (sql) => { throw new Error(`Unexpected query: ${sql}`); };

const registerId = '00000000-0000-4000-8000-000000000001';
const branchId = '00000000-0000-4000-8000-000000000002';
const productId = '00000000-0000-4000-8000-000000000003';
const categoryId = '00000000-0000-4000-8000-000000000004';
const cashier = { id: '00000000-0000-4000-8000-000000000005', role: 'kasir' };

function registerResult(overrides = {}) {
  return {
    id: registerId, branchId, code: 'COUNTER-1', name: 'Counter 1',
    metadata: {}, active: true, branchActive: true, ...overrides
  };
}

test('register preferences are user-scoped and reject use outside assigned branches', async (t) => {
  let saved;
  t.mock.method(PosRegister, 'findAll', async () => [registerResult()]);
  t.mock.method(PosRegisterUserPreference, 'findAll', async () => []);
  t.mock.method(PosRegisterUserPreference, 'bulkCreate', async ([values]) => { saved = values; return [values]; });
  t.mock.method(PosRegisterUserPreference, 'findOne', async () => modelInstance({ preferences: { compactMode: true }, updatedAt: 'now' }));
  const db = { query: unexpectedQuery };
  const service = createPosRegisterService({ db, getUserBranchIds: async () => [branchId] });

  assert.deepEqual(await service.getPreferences(registerId, cashier), {
    registerId, preferences: {}, updatedAt: null
  });
  assert.deepEqual(await service.updatePreferences(registerId, { compactMode: true }, cashier), {
    registerId, preferences: { compactMode: true }, updatedAt: 'now'
  });
  assert.equal(saved.userId, cashier.id);

  const outOfBranch = createPosRegisterService({
    db,
    getUserBranchIds: async () => ['00000000-0000-4000-8000-000000000099']
  });
  await assert.rejects(outOfBranch.getPreferences(registerId, cashier), {
    code: 'BRANCH_ACCESS_DENIED',
    status: 403
  });
});

test('cashier register listing is limited to active registers in assigned branches', async () => {
  let queryOptions;
  let queryText;
  const service = createPosRegisterService({
    db: {
      async query(sql, options) {
        queryText = sql;
        queryOptions = options;
        return [];
      }
    },
    getUserBranchIds: async () => [branchId]
  });
  await service.listRegisters(cashier);
  assert.match(queryOptions.replacements.branchIds[0], /00000000-0000-4000-8000-000000000002/);
  assert.equal(queryOptions.replacements.isAdmin, false);
  assert.match(queryText, /r\.active = true AND b\.active = true/);
  assert.match(queryText, /r\.branch_id IN \(:branchIds\)/);

  let queried = false;
  const unassignedCashier = createPosRegisterService({
    db: { async query() { queried = true; return []; } },
    getUserBranchIds: async () => []
  });
  assert.deepEqual(await unassignedCashier.listRegisters(cashier), []);
  assert.equal(queried, false);
});

test('favorite writes validate active product and category IDs before replacing favorites', async (t) => {
  let transactionCount = 0;
  t.mock.method(PosRegister, 'findAll', async () => [registerResult()]);
  t.mock.method(Product, 'findAll', async () => []);
  const db = {
    query: unexpectedQuery,
    async transaction(callback) {
      transactionCount += 1;
      return callback({});
    }
  };
  const service = createPosRegisterService({ db, getUserBranchIds: async () => [branchId] });

  await assert.rejects(service.updateFavorites(registerId, {
    productIds: [productId], categoryIds: [categoryId]
  }, cashier), { code: 'INVALID_FAVORITE_PRODUCTS', status: 400 });
  assert.equal(transactionCount, 0);
});

test('favorite updates persist only the authenticated cashier favorites for the selected register', async (t) => {
  const tx = { id: 'tx' };
  const writes = [];
  for (const [model, label] of [[PosRegisterFavoriteProduct, 'product'], [PosRegisterFavoriteCategory, 'category']]) {
    t.mock.method(model, 'destroy', async ({ where, transaction }) => { writes.push({ label, op: 'clear', where, transaction }); return 0; });
    t.mock.method(model, 'create', async (values, { transaction }) => { writes.push({ label, op: 'add', values, transaction }); return values; });
  }
  t.mock.method(PosRegister, 'findAll', async () => [registerResult()]);
  t.mock.method(Product, 'findAll', async () => [{ id: productId }]);
  t.mock.method(ProductCategory, 'findAll', async () => [{ id: categoryId }]);
  const db = {
    query: unexpectedQuery,
    async transaction(callback) {
      return callback(tx);
    }
  };
  const service = createPosRegisterService({ db, getUserBranchIds: async () => [branchId] });
  const result = await service.updateFavorites(registerId, {
    productIds: [productId], categoryIds: [categoryId]
  }, cashier);

  assert.deepEqual(result, { registerId, productIds: [productId], categoryIds: [categoryId] });
  const scope = { registerId, userId: cashier.id };
  assert.deepEqual(writes.filter((write) => write.op === 'clear').map(({ label, where }) => ({ label, where })), [
    { label: 'product', where: scope },
    { label: 'category', where: scope }
  ]);
  assert.deepEqual(writes.filter((write) => write.op === 'add').map(({ values }) => values), [
    { ...scope, productId },
    { ...scope, categoryId }
  ]);
  assert.ok(writes.every((write) => write.transaction === tx));
});

test('register DTOs bound metadata and require complete favorite replacement sets', () => {
  assert.ok(posRegisterSchemas.registerCreate.validate({
    branchId, code: ' R1 ', name: ' Register 1 '
  }).error === undefined);
  assert.ok(posRegisterSchemas.registerUpdate.validate({}).error);
  assert.ok(posRegisterSchemas.favoritesUpdate.validate({ productIds: [productId] }).error);
  assert.ok(posRegisterSchemas.favoritesUpdate.validate({
    productIds: [productId, productId], categoryIds: []
  }).error);
});
