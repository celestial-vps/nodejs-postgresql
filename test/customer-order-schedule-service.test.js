import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerOrderScheduleService } from '../src/services/customer-order-schedule-service.js';

test('creates recurring schedules only from the signed-in customer’s paid sale', async () => {
  const created = [];
  const service = createCustomerOrderScheduleService({
    customerModel: { findOne: async () => ({ id: 'customer-1' }) },
    saleModel: {
      findOne: async ({ where }) => where.id === 'sale-1'
        ? { items: [{ productId: 'product-1', quantity: 2 }] }
        : null
    },
    saleItemModel: {},
    scheduleModel: {
      create: async (record) => {
        created.push(record);
        return record;
      }
    },
    clock: () => new Date('2026-01-31T12:30:00.000Z')
  });

  await assert.rejects(service.createFromSale('user-1', {
    saleId: 'sale-2',
    name: 'Monthly order',
    frequency: 'monthly',
    intervalCount: 1
  }), { code: 'SALE_NOT_REUSABLE', status: 404 });

  const schedule = await service.createFromSale('user-1', {
    saleId: 'sale-1',
    name: 'Monthly order',
    frequency: 'monthly',
    intervalCount: 1
  });
  assert.equal(schedule.anchorDay, 31);
  assert.equal(schedule.nextRunAt.toISOString(), '2026-02-28T12:30:00.000Z');
  assert.deepEqual(created[0].items, [{ productId: 'product-1', quantity: 2 }]);
});

test('notifies once per due schedule and preserves month-end dates when advancing', async () => {
  const updates = [];
  const notices = [];
  const drafts = [];
  const dueSchedule = {
    id: 'schedule-1',
    customerId: 'customer-1',
    frequency: 'monthly',
    intervalCount: 1,
    anchorDay: 31,
    nextRunAt: new Date('2026-02-28T02:00:00.000Z'),
    async update(values) {
      updates.push(values);
      Object.assign(this, values);
    }
  };
  const service = createCustomerOrderScheduleService({
    database: {
      transaction: async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } })
    },
    customerModel: { findByPk: async () => ({ userId: 'user-1' }) },
    scheduleModel: { findAll: async () => [dueSchedule] },
    draftModel: {
      create: async (draft) => {
        drafts.push(draft);
        return draft;
      }
    },
    notificationModel: {
      create: async (notice) => notices.push(notice)
    },
    clock: () => new Date('2026-02-28T03:00:00.000Z')
  });

  assert.deepEqual(await service.notifyDueSchedules(), { processed: 1, notified: 1 });
  assert.equal(notices.length, 1);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].scheduleId, 'schedule-1');
  assert.equal(drafts[0].status, 'pending');
  assert.equal(notices[0].data.orderScheduleId, 'schedule-1');
  assert.equal(notices[0].data.orderDraftId, drafts[0].id);
  assert.equal(updates[0].nextRunAt.toISOString(), '2026-03-31T02:00:00.000Z');
});
