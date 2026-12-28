import test from 'node:test';
import assert from 'node:assert/strict';
import { replicaRoutingOptions, runOnReadReplica } from '../src/utils/read-replica.js';

test('queries use the primary by default', () => {
  assert.deepEqual(replicaRoutingOptions({ type: 'SELECT' }), { type: 'SELECT', useMaster: true });
  assert.deepEqual(replicaRoutingOptions(), { useMaster: true });
});

test('a query may opt in to the replica with readReplica', () => {
  assert.deepEqual(replicaRoutingOptions({ type: 'SELECT', readReplica: true }), { type: 'SELECT', useMaster: false });
});

test('queries inside runOnReadReplica go to the replica, including after an await', async () => {
  const options = await runOnReadReplica(async () => {
    await new Promise((resolve) => setImmediate(resolve));
    return replicaRoutingOptions({ type: 'SELECT' });
  });
  assert.equal(options.useMaster, false);
  assert.equal(replicaRoutingOptions({ type: 'SELECT' }).useMaster, true, 'context must not leak outside the callback');
});

test('an explicit useMaster always wins', async () => {
  assert.equal(replicaRoutingOptions({ useMaster: false }).useMaster, false);
  const options = await runOnReadReplica(async () => replicaRoutingOptions({ useMaster: true }));
  assert.equal(options.useMaster, true);
});
