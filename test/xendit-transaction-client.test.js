import test from 'node:test';
import assert from 'node:assert/strict';
import { createXenditTransactionClient } from '../src/services/xendit-transaction-client.js';

test('Xendit transaction client requests Jakarta date boundaries and paginates safely', async () => {
  const urls = [];
  const client = createXenditTransactionClient({
    secretKey: 'test-secret',
    fetchImpl: async (url, options) => {
      urls.push({ url: new URL(url), options });
      return {
        ok: true,
        async json() {
          return urls.length === 1
            ? { data: [{ id: 'transaction-1' }], has_more: true }
            : { data: [{ id: 'transaction-2' }], has_more: false };
        }
      };
    }
  });
  const result = await client.listTransactions({ from: '2026-02-01', to: '2026-02-02' });
  assert.deepEqual(result.map((item) => item.id), ['transaction-1', 'transaction-2']);
  const firstCreated = JSON.parse(urls[0].url.searchParams.get('created'));
  assert.equal(firstCreated.gte, '2026-01-31T17:00:00.000Z');
  assert.equal(firstCreated.lte, '2026-02-02T16:59:59.999Z');
  assert.equal(urls[0].url.searchParams.get('statuses'), 'SUCCESS');
  assert.equal(urls[1].url.searchParams.get('after_id'), 'transaction-1');
  assert.match(urls[0].options.headers.authorization, /^Basic /);
});

test('Xendit transaction client reports missing configuration and invalid pagination', async () => {
  const unconfigured = createXenditTransactionClient({ secretKey: '' });
  await assert.rejects(
    unconfigured.listTransactions({ from: '2026-02-01', to: '2026-02-01' }),
    { code: 'XENDIT_NOT_CONFIGURED' }
  );

  const invalidPage = createXenditTransactionClient({
    secretKey: 'test-secret',
    fetchImpl: async () => ({ ok: true, async json() { return { data: [], has_more: true }; } })
  });
  await assert.rejects(
    invalidPage.listTransactions({ from: '2026-02-01', to: '2026-02-01' }),
    { code: 'XENDIT_INVALID_PAGINATION' }
  );
});
