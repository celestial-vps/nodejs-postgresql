import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabaseMaintenanceJob } from '../src/services/database-maintenance-cron.js';

function fakeRepository({ batches = [], defaultRows = 0 } = {}) {
  const calls = [];
  return {
    calls,
    async ensureAuditLogPartitions(months) { calls.push(['partitions', months]); return 1; },
    async countDefaultAuditLogRows() { return defaultRows; },
    async deletePublishedOutboxBatch(days, limit) { calls.push(['outbox', days, limit]); return batches.shift() ?? 0; }
  };
}

function recordingLog() {
  const warnings = [];
  return { warnings, info() {}, error() {}, warn(details, message) { warnings.push({ details, message }); } };
}

test('maintenance keeps deleting outbox batches until one comes back short', async () => {
  const repository = fakeRepository({ batches: [5000, 5000, 12] });
  const result = await createDatabaseMaintenanceJob({ repository, retentionDays: 7, log: recordingLog() }).run();
  assert.deepEqual(result, { partitionsCreated: 1, defaultPartitionRows: 0, outboxDeleted: 10012 });
  assert.deepEqual(repository.calls, [['partitions', 3], ['outbox', 7, 5000], ['outbox', 7, 5000], ['outbox', 7, 5000]]);
});

test('maintenance stops after 200 full batches so one run stays bounded', async () => {
  const repository = fakeRepository({ batches: Array(500).fill(5000) });
  const result = await createDatabaseMaintenanceJob({ repository, retentionDays: 7, log: recordingLog() }).run();
  assert.equal(result.outboxDeleted, 200 * 5000);
});

test('maintenance warns when audit rows landed in the default partition', async () => {
  const log = recordingLog();
  await createDatabaseMaintenanceJob({ repository: fakeRepository({ defaultRows: 4 }), retentionDays: 7, log }).run();
  assert.equal(log.warnings.length, 1);
  assert.deepEqual(log.warnings[0].details, { rows: 4 });
});
