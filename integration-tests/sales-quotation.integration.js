import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/quotations', '../src/routes/sales-quotation-routes.js');
let admin;
const quote = (overrides = {}) => ({
  customerName: 'PT Pelanggan',
  customerContact: 'budi@example.test',
  issuedOn: '2026-12-01',
  validUntil: '2099-12-31',
  lines: [{ description: 'Kabel', quantity: 2, unitPrice: 1000 }, { description: 'Konektor', quantity: 1, unitPrice: 500 }],
  discountAmount: 500,
  taxRate: 11,
  ...overrides
});

beforeEach(async () => {
  await truncate('sales_quotations');
  await deleteFixtures();
  admin = await createUser('admin');
});
after(async () => {
  await truncate('sales_quotations');
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('quotations compute line amounts, discount and tax on the server', async () => {
  const created = await app.call('POST', '/quotations', { user: admin, body: quote() });
  assert.equal(created.status, 201);
  assert.match(created.body.data.quoteNumber, /^QT-\d{8}-[0-9A-F]{6}$/);
  assert.equal(created.body.data.status, 'draft');
  assert.equal(Number(created.body.data.total), 2220);

  const [row] = (await app.call('GET', '/quotations', { user: admin })).body.data;
  assert.equal(row.customerName, 'PT Pelanggan');
  assert.deepEqual([row.subtotal, row.discountAmount, row.taxRate, row.taxAmount, row.total].map(Number), [2500, 500, 11, 220, 2220]);
  assert.deepEqual(row.lines.map((line) => line.amount), [2000, 500]);
  assert.equal(row.issuedOn, '2026-12-01');

  const tooMuch = await app.call('POST', '/quotations', { user: admin, body: quote({ discountAmount: 3000 }) });
  assert.equal(tooMuch.status, 400);
});

test('quotations are searchable and filterable by status', async () => {
  const first = await app.call('POST', '/quotations', { user: admin, body: quote({ customerName: 'Toko Maju' }) });
  await app.call('POST', '/quotations', { user: admin, body: quote({ customerName: 'CV Sentosa', issuedOn: '2026-11-01' }) });
  await app.call('PATCH', `/quotations/${first.body.data.id}/status`, { user: admin, body: { status: 'sent' } });
  assert.deepEqual((await app.call('GET', '/quotations', { user: admin })).body.data.map((row) => row.customerName), ['Toko Maju', 'CV Sentosa']);
  assert.deepEqual((await app.call('GET', '/quotations?search=sento', { user: admin })).body.data.map((row) => row.customerName), ['CV Sentosa']);
  assert.deepEqual((await app.call('GET', `/quotations?search=${first.body.data.quoteNumber.slice(-6).toLowerCase()}`, { user: admin })).body.data.map((row) => row.customerName), ['Toko Maju']);
  assert.deepEqual((await app.call('GET', '/quotations?status=sent', { user: admin })).body.data.map((row) => row.customerName), ['Toko Maju']);
  assert.deepEqual((await app.call('GET', '/quotations?limit=1', { user: admin })).body.data.length, 1);
});

test('only drafts can be edited or deleted and status follows draft -> sent -> decision', async () => {
  const created = await app.call('POST', '/quotations', { user: admin, body: quote() });
  const id = created.body.data.id;
  const edited = await app.call('PUT', `/quotations/${id}`, { user: admin, body: quote({ discountAmount: 0, taxRate: 0 }) });
  assert.equal(edited.status, 200);
  assert.equal(Number(edited.body.data.total), 2500);
  assert.equal(edited.body.data.quoteNumber, created.body.data.quoteNumber);

  assert.equal((await app.call('PATCH', `/quotations/${id}/status`, { user: admin, body: { status: 'accepted' } })).status, 409);
  const sent = await app.call('PATCH', `/quotations/${id}/status`, { user: admin, body: { status: 'sent' } });
  assert.deepEqual(sent.body.data, { id, status: 'sent' });
  assert.equal((await app.call('PUT', `/quotations/${id}`, { user: admin, body: quote() })).status, 409);
  assert.equal((await app.call('DELETE', `/quotations/${id}`, { user: admin })).status, 409);
  assert.equal((await app.call('PATCH', `/quotations/${id}/status`, { user: admin, body: { status: 'accepted' } })).body.data.status, 'accepted');
  assert.equal((await app.call('PATCH', `/quotations/${id}/status`, { user: admin, body: { status: 'rejected' } })).status, 409);

  const expired = await app.call('POST', '/quotations', { user: admin, body: quote({ issuedOn: '2020-01-01', validUntil: '2020-01-31' }) });
  await app.call('PATCH', `/quotations/${expired.body.data.id}/status`, { user: admin, body: { status: 'sent' } });
  const late = await app.call('PATCH', `/quotations/${expired.body.data.id}/status`, { user: admin, body: { status: 'accepted' } });
  assert.equal(late.status, 409);
  assert.equal((await app.call('PATCH', `/quotations/${expired.body.data.id}/status`, { user: admin, body: { status: 'expired' } })).body.data.status, 'expired');

  const draft = await app.call('POST', '/quotations', { user: admin, body: quote() });
  assert.deepEqual((await app.call('DELETE', `/quotations/${draft.body.data.id}`, { user: admin })).body.data, { deleted: true });
  assert.equal((await app.call('PATCH', `/quotations/${randomUUID()}/status`, { user: admin, body: { status: 'sent' } })).status, 404);
  assert.equal((await app.call('GET', '/quotations', { user: await createUser('kasir') })).status, 403);
});
