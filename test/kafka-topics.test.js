import test from 'node:test';
import assert from 'node:assert/strict';
import { kafkaTopicSpecs } from '../src/config/kafka-topics.js';

const specs = (replicationFactor) => kafkaTopicSpecs({
  mainTopics: ['pos.payment.requested', 'pos.order.completed'],
  deadLetterTopics: ['pos.payment.requested.dlt'],
  partitions: 6,
  replicationFactor
});
const minInSync = (spec) => spec.configEntries.find((entry) => entry.name === 'min.insync.replicas').value;

test('production cluster: replication 3 with min.insync.replicas 2 on every topic', () => {
  for (const spec of specs(3)) {
    assert.equal(spec.replicationFactor, 3);
    assert.equal(minInSync(spec), '2');
  }
  assert.deepEqual(specs(3).map((spec) => spec.numPartitions), [6, 6, 1], 'dead letter topics keep one partition');
});

test('single development broker: replication 1 and min.insync.replicas 1', () => {
  for (const spec of specs(1)) {
    assert.equal(spec.replicationFactor, 1);
    assert.equal(minInSync(spec), '1');
  }
});
