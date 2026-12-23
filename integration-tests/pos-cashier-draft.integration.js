import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createBranch, createUser, createWarehouse, deleteFixtures, grantBranch, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/drafts', '../src/routes/pos-cashier-draft-routes.js');
let cashierA; let cashierB; let otherBranchCashier; let admin; let warehouseId;
const draft = (overrides = {}) => ({
  id: randomUUID(), name: 'Meja 4', warehouseId,
  items: [{ product: { id: randomUUID(), name: 'Kopi', salePrice: 15000, costPrice: 9000 }, quantity: 2 }],
  ...overrides
});
const cleanup = async () => {
  await sequelize.query("DELETE FROM pos_cashier_drafts WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@example.test')");
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  const branch = await createBranch();
  const otherBranch = await createBranch();
  warehouseId = await createWarehouse(branch);
  cashierA = await createUser('kasir');
  cashierB = await createUser('kasir');
  otherBranchCashier = await createUser('kasir');
  admin = await createUser('admin');
  await grantBranch(cashierA.id, branch);
  await grantBranch(cashierB.id, branch);
  await grantBranch(otherBranchCashier.id, otherBranch);
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('a draft is saved without cost prices and shared with cashiers of the same branch only', async () => {
  const saved = await app.call('POST', '/drafts', { user: cashierA, body: draft() });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.data.name, 'Meja 4');
  assert.equal(saved.body.data.draft.items[0].product.costPrice, undefined);
  assert.equal(saved.body.data.draft.items[0].product.salePrice, 15000);
  assert.ok(saved.body.data.expiresAt);

  const ownList = await app.call('GET', '/drafts', { user: cashierA });
  assert.deepEqual(ownList.body.data.map((row) => [row.id, row.createdByName]), [[saved.body.data.id, cashierA.name]]);
  assert.equal((await app.call('GET', '/drafts', { user: cashierB })).body.data.length, 1);
  assert.deepEqual((await app.call('GET', '/drafts', { user: otherBranchCashier })).body.data, []);
  assert.equal((await app.call('GET', '/drafts', { user: admin })).body.data.length, 1);
});

test('only the author can overwrite a draft, and expired drafts are hidden', async () => {
  const body = draft();
  await app.call('POST', '/drafts', { user: cashierA, body });
  const renamed = await app.call('POST', '/drafts', { user: cashierA, body: { ...body, name: 'Meja 5' } });
  assert.equal(renamed.body.data.name, 'Meja 5');
  assert.equal((await app.call('POST', '/drafts', { user: cashierB, body: { ...body, name: 'Ambil alih' } })).status, 404);
  await sequelize.query("UPDATE pos_cashier_drafts SET expires_at = now() - interval '1 minute' WHERE id = :id", { replacements: { id: body.id } });
  assert.deepEqual((await app.call('GET', '/drafts', { user: cashierA })).body.data, []);
});

test('drafts can be deleted by the author or a cashier of the branch, not by other branches', async () => {
  const first = await app.call('POST', '/drafts', { user: cashierA, body: draft() });
  assert.equal((await app.call('DELETE', `/drafts/${first.body.data.id}`, { user: otherBranchCashier })).status, 404);
  const deleted = await app.call('DELETE', `/drafts/${first.body.data.id}`, { user: cashierB });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.body.data, { deleted: true });
  assert.equal((await app.call('DELETE', `/drafts/${first.body.data.id}`, { user: cashierA })).status, 404);
});
