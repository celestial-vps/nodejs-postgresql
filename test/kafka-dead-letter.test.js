import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeadLetterHandler, NonRetryableMessageError } from '../src/services/kafka-dead-letter.js';

const silentLogger = { warn: () => undefined, error: () => undefined };
const record = { topic: 'pos.payment.requested', partition: 2, message: { key: 'sale-1', value: '{"saleId":"x"}', offset: '41', headers: { trace: 't1' } } };

function setup({ sendFails = false } = {}) {
  const sent = [];
  const delays = [];
  const failures = [];
  const handle = createDeadLetterHandler({
    producer: { send: async (payload) => { if (sendFails) throw new Error('broker down'); sent.push(payload); } },
    deadLetterTopic: 'pos.payment.requested.dlt',
    maxAttempts: 3,
    baseDelayMs: 100,
    logger: silentLogger,
    reportFailure: (error, job) => failures.push(job),
    delay: async (ms) => { delays.push(ms); }
  });
  return { handle, sent, delays, failures };
}

test('a message that succeeds is processed once and nothing goes to the DLT', async () => {
  const { handle, sent } = setup();
  let calls = 0;
  const result = await handle(record, async () => { calls += 1; });
  assert.deepEqual(result, { status: 'processed', attempts: 1 });
  assert.equal(calls, 1);
  assert.equal(sent.length, 0);
});

test('a transient failure is retried with exponential backoff and then succeeds', async () => {
  const { handle, sent, delays } = setup();
  let calls = 0;
  const result = await handle(record, async () => { calls += 1; if (calls < 3) throw new Error('db timeout'); });
  assert.deepEqual(result, { status: 'processed', attempts: 3 });
  assert.deepEqual(delays, [100, 200]);
  assert.equal(sent.length, 0);
});

test('a message failing every attempt is copied to the DLT with failure headers', async () => {
  const { handle, sent, delays, failures } = setup();
  let calls = 0;
  const result = await handle(record, async () => { calls += 1; throw new Error('period closed'); });
  assert.deepEqual(result, { status: 'dead-lettered', attempts: 3 });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);
  assert.equal(sent.length, 1);
  const [message] = sent[0].messages;
  assert.equal(sent[0].topic, 'pos.payment.requested.dlt');
  assert.equal(message.key, 'sale-1');
  assert.equal(message.value, '{"saleId":"x"}');
  assert.equal(message.headers.trace, 't1');
  assert.equal(message.headers['x-dlt-original-topic'], 'pos.payment.requested');
  assert.equal(message.headers['x-dlt-original-partition'], '2');
  assert.equal(message.headers['x-dlt-original-offset'], '41');
  assert.equal(message.headers['x-dlt-attempts'], '3');
  assert.equal(message.headers['x-dlt-error'], 'period closed');
  assert.deepEqual(failures, ['pos.payment.requested-dead-letter']);
});

test('a non-retryable error goes to the DLT without retries', async () => {
  const { handle, sent, delays } = setup();
  let calls = 0;
  const result = await handle(record, async () => { calls += 1; throw new NonRetryableMessageError('bad json'); });
  assert.deepEqual(result, { status: 'dead-lettered', attempts: 1 });
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
  assert.equal(sent[0].messages[0].headers['x-dlt-attempts'], '1');
});

test('if the DLT cannot be written, handle rejects so the offset is not committed', async () => {
  const { handle } = setup({ sendFails: true });
  await assert.rejects(handle(record, async () => { throw new NonRetryableMessageError('bad json'); }), /broker down/);
});
