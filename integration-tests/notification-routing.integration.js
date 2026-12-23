import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/notification-routing', '../src/routes/notification-routing-routes.js');
const { notificationRoutingService } = await import('../src/services/notification-routing-service.js');
let admin;

beforeEach(async () => {
  await truncate('notification_delivery_rules');
  await deleteFixtures();
  admin = await createUser('admin');
});
after(async () => {
  await truncate('notification_delivery_rules');
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('default rules are created once, listed in order and can be switched off and on', async () => {
  await notificationRoutingService.ensureDefaults();
  await notificationRoutingService.ensureDefaults();
  const list = await app.call('GET', '/notification-routing', { user: admin });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.map((rule) => [rule.eventKey, rule.channel, rule.active]), [
    ['payment.done', 'push', true], ['payment.done', 'whatsapp', true], ['payment.failed', 'push', true], ['payment.failed', 'whatsapp', true]
  ]);
  const whatsapp = list.body.data.find((rule) => rule.eventKey === 'payment.done' && rule.channel === 'whatsapp');
  const off = await app.call('PATCH', `/notification-routing/${whatsapp.id}`, { user: admin, body: { active: false } });
  assert.equal(off.status, 200);
  assert.deepEqual([off.body.data.id, off.body.data.active], [whatsapp.id, false]);
  assert.ok(off.body.data.updatedAt);
  assert.equal(await notificationRoutingService.isEnabled('payment.done', 'whatsapp'), false);
  assert.equal(await notificationRoutingService.isEnabled('payment.done', 'push'), true);
  assert.equal(await notificationRoutingService.isEnabled('payment.unknown', 'push'), false);
  const [{ updated_by: updatedBy }] = await sequelize.query('SELECT updated_by FROM notification_delivery_rules WHERE id=:id', { replacements: { id: whatsapp.id }, type: 'SELECT' });
  assert.equal(updatedBy, admin.id);
  assert.equal((await app.call('PATCH', `/notification-routing/${whatsapp.id}`, { user: admin, body: { active: true } })).body.data.active, true);
});

test('updating an unknown rule answers not found', async () => {
  const response = await app.call('PATCH', `/notification-routing/${randomUUID()}`, { user: admin, body: { active: false } });
  assert.equal(response.status, 404);
});
