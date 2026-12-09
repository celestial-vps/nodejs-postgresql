import assert from 'node:assert/strict';
import test from 'node:test';
import { createNotificationCenterService } from '../src/services/notification-center-service.js';

function createHarness() {
  const rows = [
    { id: 'notice-1', userId: 'user-1', category: 'payment', readAt: null, createdAt: new Date('2025-01-02') },
    { id: 'notice-2', userId: 'user-1', category: 'approval', readAt: new Date('2025-01-03'), createdAt: new Date('2025-01-01') },
    { id: 'notice-3', userId: 'user-2', category: 'stock', readAt: null, createdAt: new Date('2025-01-04') }
  ];
  const model = {
    async findAndCountAll({ where, limit, offset }) {
      const matching = rows.filter((row) =>
        row.userId === where.userId && (!('readAt' in where) || row.readAt === null)
      );
      return { rows: matching.slice(offset, offset + limit), count: matching.length };
    },
    async count({ where }) {
      return rows.filter((row) => row.userId === where.userId && row.readAt === null).length;
    },
    async findOne({ where }) {
      const row = rows.find((candidate) =>
        candidate.id === where.id && candidate.userId === where.userId
      );
      return row ? { ...row, async update(values) { Object.assign(row, values); Object.assign(this, values); } } : null;
    },
    async update(values, { where }) {
      const matching = rows.filter((row) => row.userId === where.userId && row.readAt === null);
      matching.forEach((row) => Object.assign(row, values));
      return [matching.length];
    }
  };
  return {
    rows,
    service: createNotificationCenterService({
      notificationModel: model,
      clock: () => new Date('2025-02-01T00:00:00.000Z')
    })
  };
}

test('notification inbox only returns the current user notifications and unread count', async () => {
  const { service } = createHarness();
  const result = await service.listMine('user-1', { page: 1, limit: 20 });

  assert.deepEqual(result.data.map((row) => row.id), ['notice-1', 'notice-2']);
  assert.equal(result.unreadCount, 1);
  assert.equal(result.pagination.total, 2);
});

test('marking another user notification as read returns not found', async () => {
  const { service } = createHarness();

  await assert.rejects(service.markRead('user-1', 'notice-3'), {
    code: 'NOTIFICATION_NOT_FOUND'
  });
});

test('mark all read updates only the current user unread notifications', async () => {
  const { service, rows } = createHarness();

  const result = await service.markAllRead('user-1');

  assert.equal(result.updated, 1);
  assert.ok(rows[0].readAt);
  assert.equal(rows[1].readAt.toISOString(), '2025-01-03T00:00:00.000Z');
  assert.equal(rows[2].readAt, null);
});
