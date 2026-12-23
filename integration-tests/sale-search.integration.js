import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { createBranch, createSale, createUser, createWarehouse, deleteFixtures } from './helpers.js';

const { SaleRepository } = await import('../src/repositories/sale-repository.js');
const repository = new SaleRepository();
let saleA; let branchA; let branchB;

beforeEach(async () => {
  await deleteFixtures();
  const cashier = await createUser('kasir');
  branchA = await createBranch();
  branchB = await createBranch();
  saleA = await createSale(cashier.id);
  await sequelize.query('UPDATE sales SET warehouse_id=:warehouseId WHERE id=:saleA', { replacements: { warehouseId: await createWarehouse(branchA), saleA } });
});
after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('transaction search honours the branch scope, including an empty scope', async () => {
  const query = saleA.slice(0, 8);
  assert.deepEqual((await repository.searchTransactions({ query, limit: 10 })).map((sale) => sale.id), [saleA]);
  assert.deepEqual((await repository.searchTransactions({ query, limit: 10, branchIds: [branchA] })).map((sale) => sale.id), [saleA]);
  assert.deepEqual((await repository.searchTransactions({ query, limit: 10, branchIds: [branchB, branchA] })).map((sale) => sale.id), [saleA]);
  assert.deepEqual(await repository.searchTransactions({ query, limit: 10, branchIds: [branchB] }), []);
  assert.deepEqual(await repository.searchTransactions({ query, limit: 10, branchIds: [] }), []);
});
