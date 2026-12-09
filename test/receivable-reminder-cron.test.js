import assert from 'node:assert/strict';
import test from 'node:test';
import { createReceivableReminderCron } from '../src/services/receivable-reminder-cron.js';

test('due receivable follow-ups notify the assigned salesperson once', async () => {
  const now = new Date('2026-03-15T01:00:00.000Z');
  const notifications = [];
  const followUp = {
    id: 'follow-up-1',
    reminderNotifiedAt: null,
    openItem: {
      id: 'receivable-1',
      reference: 'INV-1',
      customer: { id: 'customer-1', name: 'Customer One', salesmanId: 'salesman-1' }
    },
    async update(values) { Object.assign(this, values); }
  };
  const followUpModel = {
    async findAll() { return followUp.reminderNotifiedAt ? [] : [followUp]; }
  };
  const job = createReceivableReminderCron({
    db: { transaction: (work) => work({ LOCK: { UPDATE: 'UPDATE' } }) },
    followUpModel,
    notificationModel: { create: async (notification) => notifications.push(notification) },
    clock: () => now,
    log: { info() {}, warn() {}, error() {} }
  });

  assert.deepEqual(await job.run(), { notified: 1 });
  assert.deepEqual(await job.run(), { notified: 0 });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].userId, 'salesman-1');
  assert.equal(notifications[0].category, 'accounting');
  assert.equal(followUp.reminderNotifiedAt, now);
});

test('due follow-ups without an assigned salesperson are logged and left pending', async () => {
  const warnings = [];
  const followUp = {
    reminderNotifiedAt: null,
    openItem: {
      id: 'receivable-1',
      reference: 'INV-1',
      customer: { id: 'customer-1', name: 'Customer One', salesmanId: null }
    },
    async update(values) { Object.assign(this, values); }
  };
  const job = createReceivableReminderCron({
    db: { transaction: (work) => work({ LOCK: { UPDATE: 'UPDATE' } }) },
    followUpModel: { findAll: async () => [followUp] },
    notificationModel: { create: async () => assert.fail('no recipient should not create a notification') },
    log: { info() {}, warn: (context) => warnings.push(context), error() {} }
  });

  assert.deepEqual(await job.run(), { notified: 0 });
  assert.equal(followUp.reminderNotifiedAt, null);
  assert.equal(warnings.length, 1);
});
