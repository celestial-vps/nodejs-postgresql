import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/governance', '../src/routes/governance-analytics-routes.js');
let adminA; let adminB;

const TABLES = ['access_review_items', 'access_review_campaigns', 'sensitive_export_requests', 'report_kpi_definitions', 'storefront_analytics_events'];
beforeEach(async () => {
  await truncate(...TABLES);
  await sequelize.query("DELETE FROM users WHERE email LIKE '%@example.test'");
  adminA = await createUser('admin');
  adminB = await createUser('admin');
});
after(async () => {
  await truncate(...TABLES);
  await sequelize.query("DELETE FROM users WHERE email LIKE '%@example.test'");
  await app.close();
  await sequelize.close();
});

test('access reviews snapshot active users and can only be completed once every item is decided', async () => {
  const created = await app.call('POST', '/governance/access-reviews', { user: adminA, body: { name: 'Tinjauan Q4' } });
  assert.equal(created.status, 201);
  const campaignId = created.body.data.id;
  const items = await app.call('GET', `/governance/access-reviews/${campaignId}/items`, { user: adminA });
  const ours = items.body.data.filter((item) => [adminA.id, adminB.id].includes(item.userId));
  assert.equal(ours.length, 2);
  assert.equal(ours[0].roleCode, 'admin');

  const blocked = await app.call('POST', `/governance/access-reviews/${campaignId}/complete`, { user: adminA });
  assert.equal(blocked.status, 409);
  for (const item of items.body.data) {
    const decided = await app.call('POST', `/governance/access-reviews/items/${item.id}/decision`, { user: adminA, body: { decision: 'retain' } });
    assert.equal(decided.status, 200);
  }
  const list = await app.call('GET', '/governance/access-reviews', { user: adminA });
  assert.equal(list.body.data[0].reviewedCount, list.body.data[0].itemCount);
  assert.equal((await app.call('POST', `/governance/access-reviews/${campaignId}/complete`, { user: adminA })).status, 200);
  const late = await app.call('POST', `/governance/access-reviews/items/${items.body.data[0].id}/decision`, { user: adminA, body: { decision: 'revoke' } });
  assert.equal(late.status, 404);
});

test('sensitive exports need a different approver and a different executor', async () => {
  const requested = await app.call('POST', '/governance/sensitive-exports', { user: adminA, body: { exportType: 'customers.full', reason: 'Audit tahunan pelanggan' } });
  assert.equal(requested.status, 201);
  const id = requested.body.data.id;
  assert.equal((await app.call('POST', `/governance/sensitive-exports/${id}/decision`, { user: adminA, body: { decision: 'approved' } })).status, 409);
  const approved = await app.call('POST', `/governance/sensitive-exports/${id}/decision`, { user: adminB, body: { decision: 'approved', note: 'ok' } });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
  assert.equal((await app.call('POST', `/governance/sensitive-exports/${id}/consume`, { user: adminB })).status, 403);
  const consumed = await app.call('POST', `/governance/sensitive-exports/${id}/consume`, { user: adminA });
  assert.equal(consumed.status, 200);
  assert.equal(consumed.body.data.exportType, 'customers.full');
  assert.equal((await app.call('POST', `/governance/sensitive-exports/${id}/consume`, { user: adminA })).status, 403);
  const list = await app.call('GET', '/governance/sensitive-exports', { user: adminA });
  assert.equal(list.body.data[0].status, 'completed');
});

test('KPI definitions are listed in display order and summarised for a period', async () => {
  await app.call('POST', '/governance/kpis', { user: adminA, body: { code: 'net', label: 'Penjualan bersih', metric: 'sales_net', displayOrder: 2 } });
  await app.call('POST', '/governance/kpis', { user: adminA, body: { code: 'count', label: 'Jumlah transaksi', metric: 'sales_count', displayOrder: 1 } });
  const list = await app.call('GET', '/governance/kpis', { user: adminA });
  assert.deepEqual(list.body.data.map((row) => row.code), ['count', 'net']);
  const summary = await app.call('GET', '/governance/kpis/summary?from=2026-12-01&to=2026-12-31', { user: adminA });
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.data.map((row) => [row.code, Number(row.value)]), [['count', 0], ['net', 0]]);
});

test('storefront events are idempotent per session and counted per funnel step', async () => {
  const event = (eventId, eventName, sessionId = 'session-aaaa') =>
    app.call('POST', '/governance/storefront/events', { user: adminA, body: { sessionId, eventId, eventName } });
  assert.equal((await event('evt-00001', 'visit')).status, 200);
  await event('evt-00001', 'visit');
  await event('evt-00002', 'product_view');
  await event('evt-00001', 'visit', 'session-bbbb');
  const funnel = await app.call('GET', '/governance/storefront/funnel?from=2000-01-01&to=2100-01-01', { user: adminA });
  assert.deepEqual(funnel.body.data, [{ eventName: 'visit', sessions: 2 }, { eventName: 'product_view', sessions: 1 }]);
});

test('analytics endpoints answer with empty lists on an empty store and validate their input', async () => {
  assert.deepEqual((await app.call('GET', '/governance/sales-anomalies', { user: adminA })).body.data, []);
  assert.deepEqual((await app.call('GET', '/governance/storefront/affinity', { user: adminA })).body.data, []);
  assert.deepEqual((await app.call('GET', '/governance/vendors/price-comparison?itemType=product', { user: adminA })).body.data, []);
  assert.equal((await app.call('GET', '/governance/vendors/price-comparison?itemType=service', { user: adminA })).status, 400);
});

test('vendor price comparison lists only lines of contracts active today, cheapest first', async () => {
  await truncate('supplier_contract_lines', 'supplier_contracts');
  const [cheap, pricey] = [randomUUID(), randomUUID()];
  const productId = randomUUID();
  await sequelize.query(`INSERT INTO vendors(id,name,created_at,updated_at) VALUES (:cheap,'IT Vendor Murah',now(),now()),(:pricey,'IT Vendor Mahal',now(),now())`, { replacements: { cheap, pricey } });
  await sequelize.query(`INSERT INTO products(id,name,sku,category,sale_price,cost_price,unit,created_at,updated_at) VALUES (:productId,'IT Kabel',:sku,'Umum',10000,5000,'pcs',now(),now())`, { replacements: { productId, sku: `IT-${productId.slice(0, 8)}` } });
  const contract = async (vendorId, status, startOffset, endOffset, unitCost) => {
    const contractId = randomUUID();
    await sequelize.query(`INSERT INTO supplier_contracts(id,vendor_id,contract_number,title,start_date,end_date,payment_term_days,status,created_at,updated_at)
      VALUES (:contractId,:vendorId,:number,'Kontrak',current_date + :startOffset,current_date + :endOffset,30,:status,now(),now())`,
    { replacements: { contractId, vendorId, number: `K-${contractId.slice(0, 8)}`, startOffset, endOffset, status } });
    await sequelize.query(`INSERT INTO supplier_contract_lines(id,contract_id,item_type,product_id,unit_cost) VALUES (:id,:contractId,'product',:productId,:unitCost)`,
      { replacements: { id: randomUUID(), contractId, productId, unitCost } });
  };
  await contract(pricey, 'active', -1, 30, 7000);
  await contract(cheap, 'active', 0, 0, 6000);
  await contract(cheap, 'draft', -1, 30, 1000);
  await contract(cheap, 'active', -30, -1, 2000);
  try {
    const result = await app.call('GET', '/governance/vendors/price-comparison?itemType=product', { user: adminA });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.map((row) => [row.itemName, row.vendorName, Number(row.unitCost), row.paymentTermDays]),
      [['IT Kabel', 'IT Vendor Murah', 6000, 30], ['IT Kabel', 'IT Vendor Mahal', 7000, 30]]);
    assert.equal(result.body.data[0].itemId, productId);
    assert.equal(result.body.data[0].vendorId, cheap);
  } finally {
    await truncate('supplier_contract_lines', 'supplier_contracts');
    await sequelize.query('DELETE FROM products WHERE id=:productId', { replacements: { productId } });
    await sequelize.query('DELETE FROM vendors WHERE id IN (:ids)', { replacements: { ids: [cheap, pricey] } });
  }
});

test('only administrators can use the governance endpoints, except submitting storefront events and export requests', async () => {
  const cashier = await createUser('kasir');
  assert.equal((await app.call('GET', '/governance/access-reviews', { user: cashier })).status, 403);
  assert.equal((await app.call('POST', '/governance/sensitive-exports', { user: cashier, body: { exportType: 'sales.daily', reason: 'Rekap harian toko' } })).status, 201);
  assert.equal((await app.call('GET', '/governance/kpis', { user: undefined })).status, 401);
});
