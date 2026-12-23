import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createSale, createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/integrations', '../src/routes/integration-routes.js');
const { courierWebhookService } = await import('../src/services/courier-webhook-service.js');
let admin; let orderId;

/** A delivery fulfillment order shipped in two parcels linked to Biteship orders B-1 and B-2. */
const createShippedOrder = async () => {
  const saleId = await createSale(admin.id);
  const id = randomUUID();
  await sequelize.query(`INSERT INTO fulfillment_orders(id,sale_id,fulfillment_type,status,recipient_name,delivery_address,carrier,tracking_number)
    VALUES (:id,:saleId,'delivery','shipped','Budi','Jl. Merdeka 1','JNE','RESI-0')`, { replacements: { id, saleId } });
  for (const [providerId, trackingId] of [['B-1', 'T-1'], ['B-2', 'T-2']]) {
    await sequelize.query(`INSERT INTO fulfillment_shipments(id,fulfillment_order_id,carrier,tracking_number,carrier_provider,provider_shipment_id,provider_tracking_id)
      VALUES (gen_random_uuid(),:id,'Biteship',:tracking,'biteship',:providerId,:trackingId)`, { replacements: { id, tracking: `RESI-${providerId}`, providerId, trackingId } });
  }
  return id;
};
const shipmentStatuses = async () => (await sequelize.query(
  'SELECT provider_shipment_id AS id,status,tracking_number AS tracking,delivered_at IS NOT NULL AS delivered FROM fulfillment_shipments WHERE fulfillment_order_id=:orderId ORDER BY provider_shipment_id',
  { replacements: { orderId }, type: 'SELECT' }));
const orderStatus = async () => (await sequelize.query('SELECT status FROM fulfillment_orders WHERE id=:orderId', { replacements: { orderId }, type: 'SELECT' }))[0].status;
const cleanup = async () => {
  await truncate('courier_webhook_events');
  await sequelize.query("DELETE FROM fulfillment_orders WHERE sale_id IN (SELECT s.id FROM sales s JOIN users u ON u.id=s.user_id WHERE u.email LIKE '%@example.test')");
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  orderId = await createShippedOrder();
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('delivered events update the parcel and close the order once every parcel is delivered', async () => {
  const first = await courierWebhookService.receiveBiteship({ payload: { order_id: 'B-1', status: 'delivered', courier_waybill_id: 'WB-1' }, deliveryId: 'evt-1' });
  assert.deepEqual(first, { accepted: true, matchedShipments: 1, status: 'processed' });
  assert.deepEqual(await shipmentStatuses(), [
    { id: 'B-1', status: 'delivered', tracking: 'WB-1', delivered: true },
    { id: 'B-2', status: 'shipped', tracking: 'RESI-B-2', delivered: false }
  ]);
  assert.equal(await orderStatus(), 'shipped');

  assert.deepEqual(await courierWebhookService.receiveBiteship({ payload: { order_id: 'B-1', status: 'delivered' }, deliveryId: 'evt-1' }), { accepted: true, duplicate: true });
  const second = await courierWebhookService.receiveBiteship({ payload: { courier_tracking_id: 'T-2', status: 'delivered' }, deliveryId: 'evt-2' });
  assert.equal(second.matchedShipments, 1);
  assert.equal(await orderStatus(), 'delivered');
});

test('in-transit, cancelled and unknown events are recorded with the right outcome', async () => {
  assert.equal((await courierWebhookService.receiveBiteship({ payload: { order_id: 'B-1', status: 'on_the_way' }, deliveryId: 'evt-a' })).status, 'processed');
  assert.equal((await shipmentStatuses())[0].status, 'shipped');
  await courierWebhookService.receiveBiteship({ payload: { order_id: 'B-2', status: 'returned' }, deliveryId: 'evt-b' });
  assert.equal((await shipmentStatuses())[1].status, 'cancelled');
  const unknown = await courierWebhookService.receiveBiteship({ payload: { order_id: 'X-9', status: 'delivered' }, deliveryId: 'evt-c' });
  assert.deepEqual(unknown, { accepted: true, matchedShipments: 0, status: 'unmatched' });
  assert.deepEqual(await courierWebhookService.receiveBiteship({ payload: {} }), { accepted: true, verification: true });

  const events = await app.call('GET', '/integrations/carrier-events', { user: admin });
  assert.equal(events.status, 200);
  assert.deepEqual(events.body.data.map((row) => [row.eventKey, row.status]), [['evt-c', 'unmatched'], ['evt-b', 'processed'], ['evt-a', 'processed']]);
  assert.deepEqual((await app.call('GET', '/integrations/carrier-events?status=unmatched', { user: admin })).body.data.map((row) => row.providerShipmentId), ['X-9']);
});

test('replaying a stored event processes it again under a new key', async () => {
  await courierWebhookService.receiveBiteship({ payload: { order_id: 'Z-1', status: 'delivered' }, deliveryId: 'evt-z' });
  const [stored] = (await app.call('GET', '/integrations/carrier-events', { user: admin })).body.data;
  await sequelize.query("UPDATE fulfillment_shipments SET provider_shipment_id='Z-1' WHERE provider_shipment_id='B-1' AND fulfillment_order_id=:orderId", { replacements: { orderId } });
  const replayed = await app.call('POST', `/integrations/carrier-events/${stored.id}/replay`, { user: admin });
  assert.equal(replayed.status, 200);
  assert.equal(replayed.body.data.matchedShipments, 1);
  assert.equal((await app.call('POST', `/integrations/carrier-events/${randomUUID()}/replay`, { user: admin })).status, 404);
});
