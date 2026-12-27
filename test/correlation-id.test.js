import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { correlationIdMiddleware } from '../src/middleware/correlation-id.js';
import { getCorrelationId, normalizeCorrelationId } from '../src/utils/request-context.js';
import { createDeadLetterHandler } from '../src/services/kafka-dead-letter.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function withApp(run) {
  const app = express();
  app.use(correlationIdMiddleware());
  // Async work inside the request still sees the id (AsyncLocalStorage).
  app.get('/probe', async (request, response) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    response.json({ fromContext: getCorrelationId(), fromRequest: request.correlationId });
  });
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test('a valid caller id is kept, echoed and visible in async context', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/probe`, { headers: { 'X-Correlation-ID': 'pos-checkout-1234abcd' } });
    assert.equal(response.headers.get('x-correlation-id'), 'pos-checkout-1234abcd');
    assert.deepEqual(await response.json(), { fromContext: 'pos-checkout-1234abcd', fromRequest: 'pos-checkout-1234abcd' });
  });
});

test('a missing or unsafe id is replaced by a new UUID', async () => {
  await withApp(async (base) => {
    const missing = await fetch(`${base}/probe`);
    assert.match(missing.headers.get('x-correlation-id'), UUID);
    const unsafe = await fetch(`${base}/probe`, { headers: { 'X-Correlation-ID': 'bad id <script>' } });
    assert.match(unsafe.headers.get('x-correlation-id'), UUID);
  });
  assert.match(normalizeCorrelationId('short'), UUID);
});

test('a Kafka message handler runs with the correlation id from its header', async () => {
  const handle = createDeadLetterHandler({
    producer: { send: async () => {} }, deadLetterTopic: 'dlt', logger: { warn() {}, error() {} }, delay: async () => {}
  });
  let seen;
  await handle({ topic: 't', partition: 0, message: { offset: '1', headers: { 'x-correlation-id': Buffer.from('pos-checkout-1234abcd') } } },
    async () => { seen = getCorrelationId(); });
  assert.equal(seen, 'pos-checkout-1234abcd');
});
