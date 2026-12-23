import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  createBranch, createProduct, createUser, createVendor, createWarehouse, deleteFixtures, mockAuthentication, startApp, truncate
} from './helpers.js';

await mockAuthentication();
const app = await startApp('/invoices', '../src/routes/supplier-invoice-capture-routes.js');
let admin; let vendorId; let warehouseId; let locationId; let productId;

/** PO with one line of 10 × 1000 and, optionally, a receipt of `received` units at the same cost. */
const createOrder = async ({ received = 0, status = 'ordered' } = {}) => {
  const [[order]] = await sequelize.query(`INSERT INTO purchase_orders(id,vendor_id,warehouse_id,status,order_date,created_at,updated_at)
    VALUES (gen_random_uuid(),:vendorId,:warehouseId,:status,current_date,now(),now()) RETURNING id`, { replacements: { vendorId, warehouseId, status } });
  const lineId = randomUUID();
  await sequelize.query(`INSERT INTO purchase_order_lines(id,purchase_order_id,item_type,product_id,ordered_quantity,received_quantity,unit_cost)
    VALUES (:lineId,:orderId,'product',:productId,10,:received,1000)`, { replacements: { lineId, orderId: order.id, productId, received } });
  if (received) {
    const receiptId = randomUUID();
    await sequelize.query('INSERT INTO purchase_order_receipts(id,purchase_order_id,location_id) VALUES (:receiptId,:orderId,:locationId)', { replacements: { receiptId, orderId: order.id, locationId } });
    await sequelize.query(`INSERT INTO purchase_order_receipt_lines(id,receipt_id,purchase_order_line_id,quantity,unit_cost)
      VALUES (gen_random_uuid(),:receiptId,:lineId,:received,1000)`, { replacements: { receiptId, lineId, received } });
  }
  return order.id;
};
const invoiceForm = (fields = {}) => {
  const form = new FormData();
  const values = { supplierName: 'IT Vendor Tagih', invoiceNumber: `INV-${randomUUID().slice(0, 6)}`, invoiceDate: '2026-12-01', subtotal: '5000', taxAmount: '0', totalAmount: '5000', ...fields };
  for (const [key, value] of Object.entries(values)) form.append(key, value);
  form.append('document', new Blob([Buffer.from('%PDF-1.4 tagihan')], { type: 'application/pdf' }), 'tagihan.pdf');
  return form;
};
const cleanup = async () => {
  await truncate('supplier_invoice_captures');
  await sequelize.query("DELETE FROM purchase_order_receipts WHERE purchase_order_id IN (SELECT po.id FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id WHERE v.name LIKE 'IT %')");
  await sequelize.query("DELETE FROM purchase_order_lines WHERE purchase_order_id IN (SELECT po.id FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id WHERE v.name LIKE 'IT %')");
  await sequelize.query("DELETE FROM inventory_locations WHERE code LIKE 'IT-%'");
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  vendorId = await createVendor('IT Vendor Tagih');
  warehouseId = await createWarehouse(await createBranch());
  locationId = randomUUID();
  await sequelize.query(`INSERT INTO inventory_locations(id,warehouse_id,code,name) VALUES (:locationId,:warehouseId,:code,'Rak')`,
    { replacements: { locationId, warehouseId, code: `IT-${locationId.slice(0, 6)}` } });
  productId = await createProduct();
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('captured invoices keep the uploaded document and validate their totals', async () => {
  const created = await app.call('POST', '/invoices', { user: admin, form: invoiceForm({ subtotal: '4500', taxAmount: '495', totalAmount: '4995' }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'pending_review');
  assert.deepEqual([created.body.data.subtotal, created.body.data.taxAmount, created.body.data.totalAmount], ['4500.00', '495.00', '4995.00']);
  assert.equal(created.body.data.ocrProvider, 'manual');
  assert.equal(created.body.data.documentName, 'tagihan.pdf');
  assert.equal((await app.call('POST', '/invoices', { user: admin, form: invoiceForm({ totalAmount: '9000' }) })).status, 400);
  assert.equal((await app.call('POST', '/invoices', { user: admin, form: invoiceForm({ dueDate: '2026-11-01' }) })).status, 400);

  const document = await app.call('GET', `/invoices/${created.body.data.id}/document`, { user: admin });
  assert.equal(document.status, 200);
  assert.equal(document.headers['content-type'], 'application/pdf');
  assert.equal(document.body.toString(), '%PDF-1.4 tagihan');
  assert.equal((await app.call('GET', `/invoices/${randomUUID()}/document`, { user: admin })).status, 404);

  const list = await app.call('GET', '/invoices', { user: admin });
  assert.deepEqual(list.body.data.map((row) => [row.id, row.matchStatus, row.totalAmount]), [[created.body.data.id, 'unmatched', '4995.00']]);
  assert.equal(list.body.data[0].documentData, undefined);
});

test('match candidates list open orders with ordered and received totals, optionally per supplier', async () => {
  const orderId = await createOrder({ received: 5 });
  await createOrder({ status: 'draft' });
  const all = await app.call('GET', '/invoices/match-candidates', { user: admin });
  assert.equal(all.status, 200);
  const ours = all.body.data.filter((row) => row.supplierName === 'IT Vendor Tagih');
  assert.deepEqual(ours.map((row) => [row.purchaseOrderId, row.orderTotal, row.receivedTotal]), [[orderId, '10000.00', '5000.00']]);
  const bySupplier = await app.call('GET', '/invoices/match-candidates?supplierName=it%20vendor%20tagih', { user: admin });
  assert.deepEqual(bySupplier.body.data.map((row) => row.purchaseOrderId), [orderId]);
  assert.deepEqual((await app.call('GET', '/invoices/match-candidates?supplierName=Lain', { user: admin })).body.data, []);
});

test('three-way match gates approval and decisions are final', async () => {
  const partial = await createOrder({ received: 5 });
  const nothingReceived = await createOrder();
  const created = await app.call('POST', '/invoices', { user: admin, form: invoiceForm() });
  const id = created.body.data.id;
  assert.equal((await app.call('PATCH', `/invoices/${id}/review`, { user: admin, body: { decision: 'approved' } })).status, 409);

  const variance = await app.call('POST', `/invoices/${id}/match`, { user: admin, body: { purchaseOrderId: nothingReceived } });
  assert.equal(variance.status, 200);
  assert.equal(variance.body.data.matchStatus, 'variance');
  assert.equal(variance.body.data.matchResult.receivedMatches, false);
  assert.equal((await app.call('POST', `/invoices/${id}/match`, { user: admin, body: { purchaseOrderId: randomUUID() } })).status, 404);

  const matched = await app.call('POST', `/invoices/${id}/match`, { user: admin, body: { purchaseOrderId: partial } });
  assert.equal(matched.body.data.matchStatus, 'matched');
  assert.deepEqual(
    [matched.body.data.matchResult.supplierMatches, matched.body.data.matchResult.withinOrder, matched.body.data.matchResult.receivedTotal, matched.body.data.matchResult.variance],
    [true, true, '5000.00', '0.00']
  );
  assert.equal(matched.body.data.purchaseOrderId, partial);

  const approved = await app.call('PATCH', `/invoices/${id}/review`, { user: admin, body: { decision: 'approved', note: 'Cocok' } });
  assert.equal(approved.status, 200);
  assert.deepEqual([approved.body.data.status, approved.body.data.reviewNote], ['approved', 'Cocok']);
  assert.equal((await app.call('PATCH', `/invoices/${id}/review`, { user: admin, body: { decision: 'rejected' } })).status, 409);
  assert.equal((await app.call('POST', `/invoices/${id}/match`, { user: admin, body: { purchaseOrderId: partial } })).status, 409);
  assert.equal((await app.call('PATCH', `/invoices/${randomUUID()}/review`, { user: admin, body: { decision: 'rejected' } })).status, 404);

  const other = await app.call('POST', '/invoices', { user: admin, form: invoiceForm() });
  assert.equal((await app.call('PATCH', `/invoices/${other.body.data.id}/review`, { user: admin, body: { decision: 'rejected' } })).body.data.status, 'rejected');
  const list = await app.call('GET', '/invoices', { user: admin });
  assert.deepEqual(list.body.data.map((row) => row.status), ['rejected', 'approved']);
});
