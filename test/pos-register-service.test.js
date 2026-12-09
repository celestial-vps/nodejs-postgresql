import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosRegisterService } from '../src/services/pos-register-service.js';
import { posRegisterSchemas } from '../src/dto/pos-register-schemas.js';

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

test('register preferences are user-scoped and reject use outside assigned branches', async () => {
  let saved;
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('FROM pos_registers r')) return [registerResult()];
      if (sql.includes('FROM pos_register_user_preferences')) return [];
      if (sql.includes('INSERT INTO pos_register_user_preferences')) {
        saved = options.replacements;
        return [{ preferences: { compactMode: true }, updatedAt: 'now' }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  };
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

test('favorite writes validate active product and category IDs before replacing favorites', async () => {
  let transactionCount = 0;
  const db = {
    async query(sql) {
      if (sql.includes('FROM pos_registers r')) return [registerResult()];
      if (sql.includes('FROM products')) return [];
      throw new Error(`Favorites must not be changed after invalid product validation: ${sql}`);
    },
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

test('favorite updates persist only the authenticated cashier favorites for the selected register', async () => {
  const inserts = [];
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('FROM pos_registers r')) return [registerResult()];
      if (sql.includes('FROM products')) return [{ id: productId }];
      if (sql.includes('FROM product_categories')) return [{ id: categoryId }];
      if (sql.includes('INSERT INTO pos_register_favorite_')) inserts.push(options.replacements);
      return [];
    },
    async transaction(callback) {
      return callback({});
    }
  };
  const service = createPosRegisterService({ db, getUserBranchIds: async () => [branchId] });
  const result = await service.updateFavorites(registerId, {
    productIds: [productId], categoryIds: [categoryId]
  }, cashier);

  assert.deepEqual(result, { registerId, productIds: [productId], categoryIds: [categoryId] });
  assert.deepEqual(inserts, [
    { registerId, userId: cashier.id, favoriteId: productId },
    { registerId, userId: cashier.id, favoriteId: categoryId }
  ]);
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
