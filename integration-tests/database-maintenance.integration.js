import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createDatabaseMaintenanceJob } from '../src/services/database-maintenance-cron.js';

const ids = {};
const silentLog = { info() {}, warn() {}, error() {} };

async function outboxEvent(name, { publishedDaysAgo = null, createdDaysAgo = 30, dead = false } = {}) {
  ids[name] = randomUUID();
  await sequelize.query(`INSERT INTO outbox_events (id, aggregate_id, event_type, payload, attempts, next_attempt_at,
      published_at, dead_at, created_at, updated_at)
    VALUES (:id, :aggregateId, 'it.maintenance', '{}'::jsonb, 0, now(),
      CASE WHEN :published::int IS NULL THEN NULL ELSE now() - make_interval(days => :published::int) END,
      CASE WHEN :dead THEN now() - interval '20 days' ELSE NULL END,
      now() - make_interval(days => :created), now())`,
  { replacements: { id: ids[name], aggregateId: randomUUID(), published: publishedDaysAgo, dead, created: createdDaysAgo } });
}

after(async () => {
  await sequelize.query('DELETE FROM outbox_events WHERE id IN (:ids)', { replacements: { ids: Object.values(ids) } });
  await sequelize.close();
});

test('maintenance deletes only events published before the retention window and keeps audit partitions ahead', async () => {
  await outboxEvent('oldPublished', { publishedDaysAgo: 30 });
  await outboxEvent('recentPublished', { publishedDaysAgo: 1 });
  await outboxEvent('oldPending');
  await outboxEvent('oldDead', { dead: true });

  const result = await createDatabaseMaintenanceJob({ retentionDays: 7, log: silentLog }).run();

  const remaining = (await sequelize.query('SELECT id FROM outbox_events WHERE id IN (:ids)',
    { type: sequelize.QueryTypes.SELECT, replacements: { ids: Object.values(ids) } })).map((row) => row.id);
  assert.ok(!remaining.includes(ids.oldPublished), 'old published event is deleted');
  assert.ok(remaining.includes(ids.recentPublished), 'recent published event is kept');
  assert.ok(remaining.includes(ids.oldPending), 'undelivered event is kept');
  assert.ok(remaining.includes(ids.oldDead), 'dead event is kept for investigation');
  assert.ok(result.outboxDeleted >= 1);
  assert.equal(result.partitionsCreated, 0, 'partitions for the next months already exist');
  assert.equal(typeof result.defaultPartitionRows, 'number');
});
