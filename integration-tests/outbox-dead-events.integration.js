import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { OutboxEvent } from '../src/config/models.js';
import { SaleRepository } from '../src/repositories/sale-repository.js';

const sales = new SaleRepository();
const EVENT_TYPE = 'it.outbox-dead-events';
const cleanup = () => OutboxEvent.destroy({ where: { eventType: EVENT_TYPE } });
const createEvent = () => OutboxEvent.create({
  id: randomUUID(), aggregateId: randomUUID(), eventType: EVENT_TYPE, payload: { saleId: randomUUID() }
});
const claimMine = async () => (await sales.claimOutboxEvents(100)).filter((event) => event.eventType === EVENT_TYPE);

beforeEach(cleanup);
after(async () => {
  await cleanup();
  await sequelize.close();
});

test('a claimed event that is rescheduled keeps its last error and is not claimed again before its next attempt', async () => {
  const event = await createEvent();
  const [claimed] = await claimMine();
  assert.equal(claimed.id, event.id);
  assert.equal(claimed.attempts, 1);
  await sales.rescheduleOutbox(event.id, claimed.attempts, new Error('broker unavailable'));
  const stored = await OutboxEvent.findByPk(event.id);
  assert.equal(stored.lastError, 'broker unavailable');
  assert.ok(stored.nextAttemptAt > new Date());
  assert.deepEqual(await claimMine(), []);
});

test('an event marked dead is never claimed again and keeps the failure reason', async () => {
  const event = await createEvent();
  await claimMine();
  await sales.markOutboxDead(event.id, new Error('gave up after 20 attempts'));
  // Make it due again: only dead_at should keep it out of the claim.
  await OutboxEvent.update({ nextAttemptAt: new Date(Date.now() - 60_000) }, { where: { id: event.id } });
  assert.deepEqual(await claimMine(), []);
  const stored = await OutboxEvent.findByPk(event.id);
  assert.ok(stored.deadAt);
  assert.equal(stored.publishedAt, null);
  assert.equal(stored.lastError, 'gave up after 20 attempts');
});

test('a published event cannot be marked dead afterwards', async () => {
  const event = await createEvent();
  await claimMine();
  await sales.markOutboxPublished(event.id);
  await sales.markOutboxDead(event.id, new Error('late failure'));
  const stored = await OutboxEvent.findByPk(event.id);
  assert.ok(stored.publishedAt);
  assert.equal(stored.deadAt, null);
});
