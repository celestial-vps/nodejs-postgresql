import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/integrations', '../src/routes/integration-routes.js');
const TABLES = ['integration_webhook_deliveries', 'integration_webhook_endpoints', 'integration_api_keys'];
/** Public IP literal so the endpoint check needs no DNS; outgoing calls to it are answered by the stub below. */
const HOOK_URL = 'https://203.0.113.10/hooks/retail';
const realFetch = globalThis.fetch;
let outgoing = [];
let hookStatus = 200;
globalThis.fetch = async (url, options = {}) => {
  if (!String(url).startsWith('https://203.0.113.10/')) return realFetch(url, options);
  outgoing.push({ url: String(url), headers: options.headers, body: options.body });
  return new Response(hookStatus === 200 ? 'ok' : 'gagal', { status: hookStatus });
};
let admin;

beforeEach(async () => {
  await truncate(...TABLES);
  await deleteFixtures();
  admin = await createUser('admin');
  outgoing = [];
  hookStatus = 200;
});
after(async () => {
  globalThis.fetch = realFetch;
  await truncate(...TABLES);
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('API keys keep their scopes, are shown once and can be revoked once', async () => {
  const created = await app.call('POST', '/integrations/api-keys', { user: admin, body: { name: 'ERP Gudang', scopes: ['sales:read', 'products:read'] } });
  assert.equal(created.status, 201);
  assert.match(created.body.data.key, /^rk_/);
  const plainKey = await app.call('POST', '/integrations/api-keys', { user: admin, body: { name: 'Tanpa scope' } });
  assert.equal(plainKey.status, 201);
  const list = await app.call('GET', '/integrations/api-keys', { user: admin });
  assert.equal(list.status, 200);
  const byName = Object.fromEntries(list.body.data.map((row) => [row.name, row]));
  assert.deepEqual(byName['ERP Gudang'].scopes, ['sales:read', 'products:read']);
  assert.deepEqual(byName['Tanpa scope'].scopes, []);
  assert.equal(byName['ERP Gudang'].keyPrefix, created.body.data.key.slice(0, 11));
  assert.equal(JSON.stringify(list.body).includes(created.body.data.key), false);
  assert.equal((await app.call('DELETE', `/integrations/api-keys/${created.body.data.id}`, { user: admin })).status, 200);
  assert.equal((await app.call('DELETE', `/integrations/api-keys/${created.body.data.id}`, { user: admin })).status, 404);
  assert.ok((await app.call('GET', '/integrations/api-keys', { user: admin })).body.data.find((row) => row.name === 'ERP Gudang').revokedAt);
});

test('webhooks are created with several events, edited and rejected for unsafe URLs', async () => {
  const created = await app.call('POST', '/integrations/webhooks', { user: admin, body: { name: 'Akuntansi', url: HOOK_URL, events: ['sale.completed', 'sale.refunded'] } });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.data.events, ['sale.completed', 'sale.refunded']);
  assert.ok(created.body.data.secret.length >= 24);
  const id = created.body.data.id;
  assert.equal((await app.call('PATCH', `/integrations/webhooks/${id}`, { user: admin, body: { events: ['stock.low'], active: false } })).status, 200);
  const [row] = (await app.call('GET', '/integrations/webhooks', { user: admin })).body.data;
  assert.deepEqual([row.events, row.active, row.secret], [['stock.low'], false, undefined]);
  assert.equal((await app.call('PATCH', `/integrations/webhooks/${randomUUID()}`, { user: admin, body: { active: true } })).status, 404);
  assert.equal((await app.call('POST', '/integrations/webhooks', { user: admin, body: { name: 'Lokal', url: 'https://127.0.0.1/hook', events: ['sale.completed'] } })).status, 400);
  assert.equal((await app.call('POST', '/integrations/webhooks', { user: admin, body: { name: 'Polos', url: 'http://203.0.113.10/hook', events: ['sale.completed'] } })).status, 400);
});

test('dispatch signs the payload, only reaches subscribed endpoints and failed deliveries can be retried', async () => {
  const subscribed = await app.call('POST', '/integrations/webhooks', { user: admin, body: { name: 'Langganan', url: HOOK_URL, events: ['sale.completed'] } });
  const other = await app.call('POST', '/integrations/webhooks', { user: admin, body: { name: 'Lain', url: HOOK_URL, events: ['stock.low'] } });
  const dispatched = await app.call('POST', `/integrations/webhooks/${subscribed.body.data.id}/dispatch`, { user: admin, body: { eventName: 'sale.completed', payload: { saleId: 'S-1' } } });
  assert.equal(dispatched.status, 200);
  assert.deepEqual(dispatched.body.data.map((row) => [row.status, row.attempts]), [['delivered', 1]]);
  assert.equal(outgoing.length, 1);
  const expected = createHmac('sha256', subscribed.body.data.secret).update(outgoing[0].body).digest('hex');
  assert.equal(outgoing[0].headers['x-retail-signature'], `sha256=${expected}`);
  assert.deepEqual(JSON.parse(outgoing[0].body).data, { saleId: 'S-1' });
  assert.deepEqual((await app.call('POST', `/integrations/webhooks/${other.body.data.id}/dispatch`, { user: admin, body: { eventName: 'sale.completed', payload: {} } })).body.data, []);

  hookStatus = 500;
  const failed = await app.call('POST', `/integrations/webhooks/${subscribed.body.data.id}/dispatch`, { user: admin, body: { eventName: 'sale.completed', payload: { saleId: 'S-2' } } });
  assert.equal(failed.body.data[0].status, 'failed');
  const deliveries = await app.call('GET', '/integrations/deliveries', { user: admin });
  assert.deepEqual(deliveries.body.data.map((row) => [row.endpointName, row.status, row.responseStatus]), [['Langganan', 'failed', 500], ['Langganan', 'delivered', 200]]);
  assert.equal((await app.call('POST', `/integrations/deliveries/${deliveries.body.data[1].id}/retry`, { user: admin })).status, 404);

  hookStatus = 200;
  const retried = await app.call('POST', `/integrations/deliveries/${failed.body.data[0].id}/retry`, { user: admin });
  assert.equal(retried.status, 200);
  assert.deepEqual([retried.body.data.status, retried.body.data.attempts], ['delivered', 2]);
});
