import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { httpMetricsMiddleware, registerRuntimeGauges, registry } from '../src/config/metrics.js';
import { createDeadLetterHandler } from '../src/services/kafka-dead-letter.js';

registerRuntimeGauges({
  pool: () => ({ size: 4, available: 3, using: 1, waiting: 0 }),
  outbox: async () => ({ pending: 7, dead: 2 })
});

test('exposes event loop lag, pool, outbox and route-templated HTTP latency', async () => {
  const app = express();
  app.use(httpMetricsMiddleware());
  app.get('/api/v1/sales/:id', (request, response) => response.json({ ok: true }));
  const server = app.listen(0);
  try {
    await fetch(`http://127.0.0.1:${server.address().port}/api/v1/sales/123e4567-e89b-42d3-a456-426614174000`);
  } finally {
    server.close();
  }
  const text = await registry.metrics();
  assert.match(text, /nodejs_eventloop_lag_seconds/);
  assert.match(text, /db_pool_connections\{state="using"[^}]*\} 1/);
  assert.match(text, /db_pool_connections\{state="waiting"[^}]*\} 0/);
  assert.match(text, /outbox_events\{state="pending"[^}]*\} 7/);
  assert.match(text, /outbox_events\{state="dead"[^}]*\} 2/);
  // Route template, not the raw id: keeps label cardinality bounded.
  assert.match(text, /http_request_duration_seconds_count\{[^}]*route="\/api\/v1\/sales\/:id"[^}]*\} 1/);
  assert.doesNotMatch(text, /123e4567/);
});

test('counts Kafka messages by outcome', async () => {
  const handle = createDeadLetterHandler({
    producer: { send: async () => {} }, deadLetterTopic: 'metrics.dlt', logger: { warn() {}, error() {} }, delay: async () => {}, maxAttempts: 1
  });
  const record = { topic: 'metrics.topic', partition: 0, message: { offset: '1' } };
  await handle(record, async () => {});
  await handle(record, async () => { throw new Error('boom'); });
  const text = await registry.metrics();
  assert.match(text, /kafka_messages_total\{topic="metrics\.topic",outcome="processed"[^}]*\} 1/);
  assert.match(text, /kafka_messages_total\{topic="metrics\.topic",outcome="dead-lettered"[^}]*\} 1/);
});
