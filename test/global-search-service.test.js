import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlobalSearchService } from '../src/services/global-search-service.js';

test('requires a bounded query before searching', async () => {
  const service = createGlobalSearchService({ db: { query: async () => [] } });

  await assert.rejects(() => service.search('x'), { code: 'INVALID_SEARCH_QUERY' });
  await assert.rejects(() => service.search('x'.repeat(101)), { code: 'INVALID_SEARCH_QUERY' });
});

test('searches supported business records using bound escaped parameters', async () => {
  let call;
  const expected = [{ type: 'product', id: 'product-1', title: 'Coffee', reference: 'COF-1' }];
  const service = createGlobalSearchService({
    db: {
      query: async (sql, options) => {
        call = { sql, options };
        return expected;
      }
    }
  });

  const result = await service.search('coffee%_');

  assert.deepEqual(result, expected);
  assert.match(call.sql, /FROM products/);
  assert.match(call.sql, /FROM sales/);
  assert.match(call.sql, /FROM customers/);
  assert.match(call.sql, /FROM vendors/);
  assert.match(call.sql, /FROM accounting_journals/);
  assert.equal(call.options.replacements.pattern, '%coffee\\%\\_%');
});
