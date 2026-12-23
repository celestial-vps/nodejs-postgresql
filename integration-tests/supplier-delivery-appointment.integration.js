import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import {
  createBranch, createUser, createVendor, createWarehouse, deleteFixtures, grantBranch, mockAuthentication, startApp, truncate
} from './helpers.js';

await mockAuthentication();
const app = await startApp('/appointments', '../src/routes/supplier-delivery-appointment-routes.js');
let admin; let scopedAdmin; let vendorId; let branchB; let warehouseA; let warehouseB;

const createOrder = async (warehouseId, status = 'ordered') => {
  const [[row]] = await sequelize.query(`INSERT INTO purchase_orders(id,vendor_id,warehouse_id,status,order_date,created_at,updated_at)
    VALUES (gen_random_uuid(),:vendorId,:warehouseId,:status,current_date,now(),now()) RETURNING id`, { replacements: { vendorId, warehouseId, status } });
  return row.id;
};
const slot = (purchaseOrderId, startsAt, endsAt, dockCode = 'D1') => ({ purchaseOrderId, dockCode, carrierName: 'JNE', startsAt, endsAt });
const cleanup = async () => {
  await truncate('supplier_delivery_appointments');
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  scopedAdmin = await createUser('admin');
  vendorId = await createVendor('IT Vendor Kirim');
  const branchA = await createBranch();
  branchB = await createBranch();
  warehouseA = await createWarehouse(branchA);
  warehouseB = await createWarehouse(branchB);
  await grantBranch(scopedAdmin.id, branchB);
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('a dock cannot be double booked, but other docks and cancelled slots stay free', async () => {
  const orderId = await createOrder(warehouseA);
  const created = await app.call('POST', '/appointments', { user: admin, body: slot(orderId, '2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z') });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'scheduled');
  assert.equal(created.body.data.purchaseOrderId, orderId);

  const overlap = await app.call('POST', '/appointments', { user: admin, body: slot(await createOrder(warehouseA), '2026-12-01T08:30:00Z', '2026-12-01T09:30:00Z') });
  assert.equal(overlap.status, 409);
  assert.equal((await app.call('POST', '/appointments', { user: admin, body: slot(await createOrder(warehouseA), '2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z') })).status, 201);
  assert.equal((await app.call('POST', '/appointments', { user: admin, body: slot(await createOrder(warehouseA), '2026-12-01T08:30:00Z', '2026-12-01T09:30:00Z', 'D2') })).status, 201);
  const sameOrder = await app.call('POST', '/appointments', { user: admin, body: slot(orderId, '2026-12-02T08:00:00Z', '2026-12-02T09:00:00Z') });
  assert.equal(sameOrder.status, 409);

  await app.call('PATCH', `/appointments/${created.body.data.id}/status`, { user: admin, body: { status: 'cancelled' } });
  assert.equal((await app.call('POST', '/appointments', { user: admin, body: slot(orderId, '2026-12-01T08:00:00Z', '2026-12-01T08:45:00Z') })).status, 201);

  const draftOrder = await createOrder(warehouseA, 'draft');
  assert.equal((await app.call('POST', '/appointments', { user: admin, body: slot(draftOrder, '2026-12-02T08:00:00Z', '2026-12-02T09:00:00Z') })).status, 404);
});

test('appointments are listed with order details, filtered by status and date, and limited to the branch scope', async () => {
  const orderA = await createOrder(warehouseA);
  const orderB = await createOrder(warehouseB);
  const inA = await app.call('POST', '/appointments', { user: admin, body: slot(orderA, '2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z') });
  await app.call('POST', '/appointments', { user: admin, body: slot(orderB, '2026-12-03T08:00:00Z', '2026-12-03T09:00:00Z') });
  await app.call('PATCH', `/appointments/${inA.body.data.id}/status`, { user: admin, body: { status: 'arrived' } });

  const all = await app.call('GET', '/appointments', { user: admin });
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.data.map((row) => [row.purchaseOrderId, row.status]), [[orderB, 'scheduled'], [orderA, 'arrived']]);
  assert.equal(all.body.data[1].vendorName, 'IT Vendor Kirim');
  assert.equal(all.body.data[1].warehouseId, warehouseA);
  assert.equal(all.body.data[1].orderId, orderA);
  assert.deepEqual((await app.call('GET', '/appointments?status=arrived', { user: admin })).body.data.map((row) => row.purchaseOrderId), [orderA]);
  assert.deepEqual((await app.call('GET', '/appointments?from=2026-12-02&to=2026-12-03', { user: admin })).body.data.map((row) => row.purchaseOrderId), [orderB]);
  assert.deepEqual((await app.call('GET', '/appointments?to=2026-12-01', { user: admin })).body.data.map((row) => row.purchaseOrderId), [orderA]);

  const scoped = await app.call('GET', '/appointments', { user: scopedAdmin });
  assert.equal(scoped.status, 200);
  assert.deepEqual(scoped.body.data.map((row) => row.purchaseOrderId), [orderB]);
  assert.equal((await app.call('POST', '/appointments', { user: scopedAdmin, body: slot(orderA, '2026-12-05T08:00:00Z', '2026-12-05T09:00:00Z') })).status, 403);
  assert.equal((await app.call('PATCH', `/appointments/${inA.body.data.id}/status`, { user: scopedAdmin, body: { status: 'unloading' } })).status, 403);
});

test('status moves scheduled -> arrived -> unloading -> completed and keeps notes unless replaced', async () => {
  const orderId = await createOrder(warehouseA, 'partially_received');
  const created = await app.call('POST', '/appointments', { user: admin, body: { ...slot(orderId, '2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z'), notes: 'Truk besar' } });
  const id = created.body.data.id;
  const change = (status, notes) => app.call('PATCH', `/appointments/${id}/status`, { user: admin, body: notes === undefined ? { status } : { status, notes } });
  assert.equal((await change('completed')).status, 409);
  assert.deepEqual((await change('arrived')).body.data, { id, status: 'arrived', notes: 'Truk besar' });
  assert.equal((await change('unloading', 'Dermaga 1')).body.data.notes, 'Dermaga 1');
  assert.equal((await change('completed')).body.data.status, 'completed');
  assert.equal((await change('cancelled')).status, 409);
  assert.equal((await app.call('PATCH', '/appointments/00000000-0000-4000-8000-000000000000/status', { user: admin, body: { status: 'arrived' } })).status, 404);
});
