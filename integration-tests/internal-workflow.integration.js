import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/internal', '../src/routes/internal-workflow-routes.js');
const TABLES = [
  'product_price_change_requests', 'product_replacements', 'product_change_history', 'internal_announcement_reads',
  'internal_announcements', 'customer_service_case_events', 'customer_service_cases', 'user_saved_views', 'user_ui_preferences'
];
let adminA; let adminB; let cashier; let salesman;

const createProduct = async (salePrice = 10000) => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO products(id,name,sku,category,sale_price,cost_price,unit,created_at,updated_at)
    VALUES (:id,:name,:sku,'Umum',:salePrice,5000,'pcs',now(),now())`,
  { replacements: { id, name: `IT Produk ${id.slice(0, 6)}`, sku: `IT-${id.slice(0, 8)}`, salePrice } });
  return id;
};
const productPrice = async (id) => {
  const [rows] = await sequelize.query('SELECT sale_price FROM products WHERE id=:id', { replacements: { id } });
  return Number(rows[0].sale_price);
};

beforeEach(async () => {
  await truncate(...TABLES);
  await sequelize.query("DELETE FROM products WHERE sku LIKE 'IT-%'");
  await sequelize.query("DELETE FROM users WHERE email LIKE '%@example.test'");
  adminA = await createUser('admin');
  adminB = await createUser('admin');
  cashier = await createUser('kasir');
  salesman = await createUser('salesman');
});
after(async () => {
  await truncate(...TABLES);
  await sequelize.query("DELETE FROM products WHERE sku LIKE 'IT-%'");
  await sequelize.query("DELETE FROM users WHERE email LIKE '%@example.test'");
  await app.close();
  await sequelize.close();
});

test('price change requests need a second person and apply only if the price did not move meanwhile', async () => {
  const productId = await createProduct(10000);
  const requested = await app.call('POST', `/internal/products/${productId}/price-requests`, { user: adminA, body: { requestedPrice: 12500, reason: 'Kenaikan harga pemasok' } });
  assert.equal(requested.status, 201);
  assert.equal(requested.body.data.status, 'pending');
  assert.equal(Number(requested.body.data.previousPrice), 10000);
  assert.equal(Number(requested.body.data.requestedPrice), 12500);

  const pending = await app.call('GET', '/internal/price-requests', { user: adminB });
  assert.equal(pending.body.data.length, 1);
  assert.equal(pending.body.data[0].productId, productId);
  assert.equal(pending.body.data[0].requestedBy, adminA.id);
  assert.ok(pending.body.data[0].requesterName);

  const requestId = requested.body.data.id;
  assert.equal((await app.call('POST', `/internal/price-requests/${requestId}/decision`, { user: adminA, body: { decision: 'approved' } })).status, 403);
  const approved = await app.call('POST', `/internal/price-requests/${requestId}/decision`, { user: adminB, body: { decision: 'approved', note: 'ok' } });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
  assert.ok(approved.body.data.decidedAt);
  assert.equal(await productPrice(productId), 12500);
  assert.equal((await app.call('POST', `/internal/price-requests/${requestId}/decision`, { user: adminB, body: { decision: 'rejected' } })).status, 409);

  const history = await app.call('GET', `/internal/products/${productId}/history`, { user: adminA });
  assert.equal(history.status, 200);
  assert.equal(history.body.data.length, 1);
  assert.equal(history.body.data[0].changedFields.sale_price, true);
  assert.equal(history.body.data[0].actorId, adminB.id);
  assert.equal(Number(history.body.data[0].afterValues.sale_price), 12500);

  const stale = await app.call('POST', `/internal/products/${productId}/price-requests`, { user: cashier, body: { requestedPrice: 13000, reason: 'Penyesuaian harga' } });
  await sequelize.query('UPDATE products SET sale_price=14000 WHERE id=:productId', { replacements: { productId } });
  const conflict = await app.call('POST', `/internal/price-requests/${stale.body.data.id}/decision`, { user: adminA, body: { decision: 'approved' } });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code ?? conflict.body.error?.code, 'PRODUCT_PRICE_CHANGED');
  const rejected = await app.call('POST', `/internal/price-requests/${stale.body.data.id}/decision`, { user: adminA, body: { decision: 'rejected' } });
  assert.equal(rejected.body.data.status, 'rejected');
  assert.equal(await productPrice(productId), 14000);
  assert.equal((await app.call('GET', '/internal/price-requests?status=rejected', { user: adminA })).body.data.length, 1);
  assert.equal((await app.call('POST', `/internal/products/${randomUUID()}/price-requests`, { user: adminA, body: { requestedPrice: 1, reason: 'Tidak ada produk' } })).status, 404);
});

test('product replacements are upserted, readable by staff and removable', async () => {
  const [oldId, firstId, secondId] = [await createProduct(), await createProduct(), await createProduct()];
  assert.equal((await app.call('PUT', `/internal/products/${oldId}/replacement`, { user: adminA, body: { replacementProductId: oldId, reason: 'Sama' } })).status, 400);
  assert.equal((await app.call('PUT', `/internal/products/${oldId}/replacement`, { user: adminA, body: { replacementProductId: randomUUID(), reason: 'Hilang' } })).status, 404);
  const first = await app.call('PUT', `/internal/products/${oldId}/replacement`, { user: adminA, body: { replacementProductId: firstId, reason: 'Model lama' } });
  assert.deepEqual(first.body.data, { productId: oldId, replacementProductId: firstId, reason: 'Model lama' });
  await app.call('PUT', `/internal/products/${oldId}/replacement`, { user: adminA, body: { replacementProductId: secondId, reason: 'Model baru' } });
  const read = await app.call('GET', `/internal/products/${oldId}/replacement`, { user: cashier });
  assert.equal(read.body.data.replacementProductId, secondId);
  assert.equal(read.body.data.reason, 'Model baru');
  assert.match(read.body.data.replacementSku, /^IT-/);
  assert.equal((await app.call('DELETE', `/internal/products/${oldId}/replacement`, { user: adminA })).body.data.deleted, true);
  assert.equal((await app.call('GET', `/internal/products/${oldId}/replacement`, { user: cashier })).body.data, null);
});

test('announcements reach only their audience and branch, and read receipts are per user', async () => {
  const [branch] = await sequelize.query('SELECT id FROM store_branches LIMIT 1', { type: 'SELECT' });
  const post = (body) => app.call('POST', '/internal/announcements', { user: adminA, body });
  const general = await post({ title: 'Stok opname', body: 'Sabtu ini', audienceRoles: ['kasir', 'admin'] });
  assert.equal(general.status, 201);
  await post({ title: 'Khusus sales', body: 'Target bulanan', audienceRoles: ['salesman'] });
  await post({ title: 'Cabang tertentu', body: 'Renovasi', audienceRoles: ['kasir'], branchId: branch.id });
  await post({ title: 'Kedaluwarsa', body: 'Lama', audienceRoles: ['kasir'], startsAt: '2020-01-01T00:00:00Z', endsAt: '2020-02-01T00:00:00Z' });
  await post({ title: 'Nanti', body: 'Belum mulai', audienceRoles: ['kasir'], startsAt: '2099-01-01T00:00:00Z' });

  const cashierView = await app.call('GET', '/internal/announcements', { user: cashier });
  assert.equal(cashierView.status, 200);
  assert.deepEqual(cashierView.body.data.map((row) => [row.title, row.read]), [['Stok opname', false]]);
  assert.equal((await app.call('POST', `/internal/announcements/${general.body.data.id}/read`, { user: cashier })).status, 200);
  await app.call('POST', `/internal/announcements/${general.body.data.id}/read`, { user: cashier });
  assert.equal((await app.call('GET', '/internal/announcements', { user: cashier })).body.data[0].read, true);
  assert.equal((await app.call('GET', '/internal/announcements', { user: adminB })).body.data[0].read, false);
  assert.deepEqual((await app.call('GET', '/internal/announcements', { user: salesman })).body.data.map((row) => row.title), ['Khusus sales']);

  await sequelize.query('INSERT INTO user_branch_access(user_id,branch_id) VALUES(:user,:branch)', { replacements: { user: cashier.id, branch: branch.id } });
  try {
    const scoped = await app.call('GET', '/internal/announcements', { user: cashier });
    assert.deepEqual(scoped.body.data.map((row) => row.title).sort(), ['Cabang tertentu', 'Stok opname']);
  } finally {
    await sequelize.query('DELETE FROM user_branch_access WHERE user_id=:user', { replacements: { user: cashier.id } });
  }
  assert.equal((await app.call('POST', '/internal/announcements', { user: cashier, body: { title: 'Tidak boleh', body: 'x' } })).status, 403);
});

test('service cases are visible to their creator, assignee and admins, ordered by priority, with an event trail', async () => {
  const create = (user, body) => app.call('POST', '/internal/service-cases', { user, body: { description: 'Detail', category: 'complaint', ...body } });
  const normal = await create(cashier, { title: 'Barang rusak' });
  assert.equal(normal.status, 201);
  assert.equal(normal.body.data.status, 'open');
  const urgent = await create(cashier, { title: 'Salah kirim', priority: 'urgent', assignedTo: salesman.id });
  await create(adminA, { title: 'Kasus admin', priority: 'high' });

  assert.deepEqual((await app.call('GET', '/internal/service-cases', { user: cashier })).body.data.map((row) => row.title), ['Salah kirim', 'Barang rusak']);
  const salesView = await app.call('GET', '/internal/service-cases', { user: salesman });
  assert.deepEqual(salesView.body.data.map((row) => [row.title, row.assigneeName]), [['Salah kirim', salesman.name]]);
  assert.deepEqual((await app.call('GET', '/internal/service-cases', { user: adminB })).body.data.map((row) => row.title), ['Salah kirim', 'Kasus admin', 'Barang rusak']);
  assert.deepEqual((await app.call('GET', '/internal/service-cases?priority=high', { user: adminB })).body.data.map((row) => row.title), ['Kasus admin']);

  assert.equal((await app.call('PATCH', `/internal/service-cases/${normal.body.data.id}`, { user: salesman, body: { status: 'in_progress' } })).status, 404);
  const resolved = await app.call('PATCH', `/internal/service-cases/${urgent.body.data.id}`, { user: salesman, body: { status: 'resolved', resolution: 'Dikirim ulang', note: 'Selesai' } });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.data.status, 'resolved');
  assert.equal(resolved.body.data.resolution, 'Dikirim ulang');
  const [row] = await sequelize.query('SELECT resolved_at FROM customer_service_cases WHERE id=:id', { replacements: { id: urgent.body.data.id }, type: 'SELECT' });
  assert.ok(row.resolved_at);
  const reprioritised = await app.call('PATCH', `/internal/service-cases/${normal.body.data.id}`, { user: cashier, body: { priority: 'low', assignedTo: null } });
  assert.equal(reprioritised.body.data.priority, 'low');
  assert.equal(reprioritised.body.data.assignedTo, null);

  const events = await app.call('GET', `/internal/service-cases/${urgent.body.data.id}/events`, { user: cashier });
  assert.deepEqual(events.body.data.map((event) => [event.eventType, event.note]), [['created', 'Kasus dibuat'], ['updated', 'Selesai']]);
  assert.deepEqual((await app.call('GET', `/internal/service-cases/${normal.body.data.id}/events`, { user: salesman })).body.data, []);
  assert.equal((await app.call('GET', `/internal/service-cases/${normal.body.data.id}/events`, { user: cashier })).body.data[1].note, 'Status: open');
});

test('saved views and preferences are private to each user and keep one default per resource', async () => {
  const save = (user, body) => app.call('PUT', '/internal/saved-views', { user, body: { resource: 'products', ...body } });
  const first = await save(cashier, { name: 'Stok rendah', configuration: { filter: 'low' }, isDefault: true });
  assert.equal(first.status, 201);
  assert.equal(first.body.data.isDefault, true);
  await save(cashier, { name: 'Semua', configuration: {}, isDefault: true });
  const updated = await save(cashier, { name: 'Stok rendah', configuration: { filter: 'low', sort: 'name' } });
  assert.equal(updated.body.data.id, first.body.data.id);
  await save(salesman, { name: 'Punya sales' });

  const views = await app.call('GET', '/internal/saved-views', { user: cashier });
  assert.deepEqual(views.body.data.map((view) => [view.name, view.isDefault, view.configuration]),
    [['Semua', true, {}], ['Stok rendah', false, { filter: 'low', sort: 'name' }]]);
  await app.call('DELETE', `/internal/saved-views/${first.body.data.id}`, { user: salesman });
  assert.equal((await app.call('GET', '/internal/saved-views', { user: cashier })).body.data.length, 2);
  await app.call('DELETE', `/internal/saved-views/${first.body.data.id}`, { user: cashier });
  assert.equal((await app.call('GET', '/internal/saved-views', { user: cashier })).body.data.length, 1);

  assert.equal((await app.call('GET', '/internal/preferences/theme', { user: cashier })).body.data, null);
  assert.deepEqual((await app.call('PUT', '/internal/preferences/theme', { user: cashier, body: { value: 'dark' } })).body.data, { key: 'theme', value: 'dark' });
  await app.call('PUT', '/internal/preferences/theme', { user: cashier, body: { value: { mode: 'light', density: 2 } } });
  assert.deepEqual((await app.call('GET', '/internal/preferences/theme', { user: cashier })).body.data.value, { mode: 'light', density: 2 });
  assert.equal((await app.call('GET', '/internal/preferences/theme', { user: salesman })).body.data, null);
  assert.equal((await app.call('GET', '/internal/preferences/bad key!', { user: cashier })).status, 400);
});

test('vendor scorecard lists active vendors for admins only', async () => {
  const vendorId = randomUUID();
  await sequelize.query(`INSERT INTO vendors(id,name,created_at,updated_at) VALUES (:vendorId,'IT Vendor Skor',now(),now())`, { replacements: { vendorId } });
  try {
    const result = await app.call('GET', '/internal/vendors/scorecard?from=2026-01-01&to=2026-12-31', { user: adminA });
    assert.equal(result.status, 200);
    const ours = result.body.data.find((row) => row.vendorId === vendorId);
    assert.equal(ours.orderCount, 0);
    assert.equal(Number(ours.onTimePercent), 0);
    assert.equal((await app.call('GET', '/internal/vendors/scorecard', { user: cashier })).status, 403);
  } finally {
    await sequelize.query('DELETE FROM vendors WHERE id=:vendorId', { replacements: { vendorId } });
  }
});
