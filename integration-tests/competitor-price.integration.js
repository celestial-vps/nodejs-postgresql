import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createBranch, createProduct, createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/competitor-prices', '../src/routes/competitor-price-routes.js');
let admin;
const observation = (productId, overrides = {}) => ({
  productId, competitorName: 'Toko Sebelah', competitorPrice: 9000, observedOn: '2026-12-01', source: 'Kunjungan', ...overrides
});

beforeEach(async () => {
  await truncate('competitor_price_observations');
  await deleteFixtures();
  admin = await createUser('admin');
});
after(async () => {
  await truncate('competitor_price_observations');
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('observations are recorded for active products and compared with our price', async () => {
  const productId = await createProduct({ salePrice: 10000 });
  const other = await createProduct({ salePrice: 5000 });
  const branchId = await createBranch();
  const created = await app.call('POST', '/competitor-prices', { user: admin, body: observation(productId, { branchId }) });
  assert.equal(created.status, 201);
  await app.call('POST', '/competitor-prices', { user: admin, body: observation(other, { competitorPrice: 6000, observedOn: '2026-11-01' }) });
  const inactive = await createProduct({ active: false });
  assert.equal((await app.call('POST', '/competitor-prices', { user: admin, body: observation(inactive) })).status, 404);

  const list = await app.call('GET', '/competitor-prices', { user: admin });
  assert.deepEqual(list.body.data.map((row) => [row.productId, Number(row.ourPrice), Number(row.competitorPrice), Number(row.priceDifference)]),
    [[productId, 10000, 9000, 1000], [other, 5000, 6000, -1000]]);
  assert.equal(list.body.data[0].branchId, branchId);
  assert.match(list.body.data[0].branchName, /^IT Cabang/);
  assert.match(list.body.data[0].sku, /^IT-/);
  assert.equal(list.body.data[0].observedOn, '2026-12-01');
  assert.equal(list.body.data[1].branchName, null);
  assert.deepEqual((await app.call('GET', `/competitor-prices?productId=${other}`, { user: admin })).body.data.map((row) => row.productId), [other]);
  assert.equal((await app.call('GET', '/competitor-prices?limit=1', { user: admin })).body.data.length, 1);
});

test('observations can be edited and deleted', async () => {
  const productId = await createProduct();
  const moved = await createProduct();
  const { body } = await app.call('POST', '/competitor-prices', { user: admin, body: observation(productId) });
  const id = body.data.id;
  const updated = await app.call('PUT', `/competitor-prices/${id}`, { user: admin, body: observation(moved, { competitorPrice: 8500, notes: 'Promo' }) });
  assert.deepEqual(updated.body.data, { id });
  const [row] = (await app.call('GET', '/competitor-prices', { user: admin })).body.data;
  assert.deepEqual([row.productId, Number(row.competitorPrice), row.notes], [moved, 8500, 'Promo']);
  assert.equal((await app.call('PUT', `/competitor-prices/${randomUUID()}`, { user: admin, body: observation(moved) })).status, 404);
  assert.equal((await app.call('PUT', `/competitor-prices/${id}`, { user: admin, body: observation(randomUUID()) })).status, 404);
  assert.deepEqual((await app.call('DELETE', `/competitor-prices/${id}`, { user: admin })).body.data, { deleted: true });
  assert.equal((await app.call('DELETE', `/competitor-prices/${id}`, { user: admin })).status, 404);
  assert.equal((await app.call('GET', '/competitor-prices', { user: await createUser('kasir') })).status, 403);
});
