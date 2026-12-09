import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetDepreciationJob } from '../src/services/asset-depreciation-cron.js';

test('scheduled depreciation uses the first day of the current month in its configured timezone', async () => {
  const calls = [];
  const service = {
    async postScheduledDepreciations(periodDate) {
      calls.push(periodDate);
      return { periodDate, posted: [], skipped: [], failures: [] };
    }
  };
  const job = createAssetDepreciationJob({
    service,
    timezone: 'Asia/Jakarta',
    clock: () => new Date('2026-03-31T18:00:00.000Z'),
    log: { info() {}, error() {} }
  });

  const result = await job.runForDate();

  assert.deepEqual(calls, ['2026-04-01']);
  assert.equal(result.periodDate, '2026-04-01');
});

test('scheduled depreciation logs failures returned for individual assets', async () => {
  const errors = [];
  const failure = new Error('period is closed');
  const job = createAssetDepreciationJob({
    service: {
      async postScheduledDepreciations(periodDate) {
        return {
          periodDate,
          posted: [],
          skipped: [],
          failures: [{ equipmentId: 'asset-1', periodDate, error: failure }]
        };
      }
    },
    timezone: 'UTC',
    log: { info() {}, error: (context) => errors.push(context) }
  });

  await job.runForDate('2026-03-13');

  assert.equal(errors.length, 1);
  assert.equal(errors[0].equipmentId, 'asset-1');
  assert.equal(errors[0].err, failure);
});
