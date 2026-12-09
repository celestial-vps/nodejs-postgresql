import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryReservationMaintenanceJob } from '../src/services/inventory-reservation-cron.js';

test('maintenance expires reservations before allocating backorders', async () => {
  const calls = [];
  const job = createInventoryReservationMaintenanceJob({
    service: {
      expireReservations: async () => {
        calls.push('expire');
        return ['expired-1'];
      },
      allocateAvailableBackorders: async () => {
        calls.push('allocate');
        return { allocated: ['allocated-1'], blockedByStock: false };
      }
    },
    log: { info: () => {}, error: () => {} }
  });

  const result = await job.run();

  assert.deepEqual(calls, ['expire', 'allocate']);
  assert.deepEqual(result, { expired: 1, allocated: 1, blockedByStock: false });
});
