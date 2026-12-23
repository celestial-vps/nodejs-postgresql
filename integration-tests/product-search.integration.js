import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { createProduct, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/products', '../src/routes/product-routes.js');
let cable;

beforeEach(async () => {
  await deleteFixtures();
  cable = await createProduct();
  await sequelize.query("UPDATE products SET name='IT Kabel Listrik Tembaga' WHERE id=:id", { replacements: { id: cable } });
});
after(async () => {
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

const idsIn = (body) => JSON.stringify(body).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [];

test('exact search finds the product by name', async () => {
  const result = await app.call('GET', '/products?search=Listrik%20Tembaga');
  assert.equal(result.status, 200);
  assert.ok(idsIn(result.body).includes(cable));
});

test('a misspelled search falls back to trigram similarity instead of failing', async () => {
  for (const productType of ['sellable', 'product', 'variant']) {
    const result = await app.call('GET', `/products?search=Kabel%20Listrk%20Tembga&productType=${productType}`);
    assert.equal(result.status, 200, productType);
    assert.equal(idsIn(result.body).includes(cable), productType !== 'variant', productType);
  }
});
