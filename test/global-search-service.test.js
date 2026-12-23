import test from 'node:test';
import { Op } from 'sequelize';
import assert from 'node:assert/strict';
import { AccountingJournal, Customer, Product, Sale, Vendor } from '../src/config/models.js';
import { createGlobalSearchService } from '../src/services/global-search-service.js';

const unexpectedQuery = async (sql) => { throw new Error(`Unexpected query: ${sql}`); };

test('requires a bounded query before searching', async () => {
  const service = createGlobalSearchService({ db: { query: unexpectedQuery } });
  await assert.rejects(() => service.search('x'), { code: 'INVALID_SEARCH_QUERY' });
  await assert.rejects(() => service.search('x'.repeat(101)), { code: 'INVALID_SEARCH_QUERY' });
});

test('searches every supported record type with the escaped pattern and merges the newest first', async (t) => {
  const finders = new Map();
  const stub = (model, rows) => finders.set(model.name, t.mock.method(model, 'findAll', async () => rows));
  stub(Product, [{ id: 'product-1', name: 'Coffee', sku: 'COF-1', category: 'Drinks', updatedAt: new Date('2026-12-02') }]);
  stub(Sale, [{ id: '12345678-aaaa', paymentReference: 'PAY-1', status: 'done', createdAt: new Date('2026-12-03') }]);
  stub(Customer, [{ id: 'customer-1', name: 'Coffee Lover', customerCode: null, companyName: null, customerType: null, updatedAt: new Date('2026-12-01') }]);
  stub(Vendor, []);
  stub(AccountingJournal, []);
  const service = createGlobalSearchService({ db: { query: unexpectedQuery } });

  const result = await service.search('coffee%_');

  assert.deepEqual(result.map(({ type, id }) => ({ type, id })), [
    { type: 'sale', id: '12345678-aaaa' },
    { type: 'product', id: 'product-1' },
    { type: 'customer', id: 'customer-1' }
  ]);
  assert.equal(result[0].title, 'Transaksi 12345678');
  assert.equal(result[2].detail, 'Pelanggan');
  assert.equal(finders.size, 5);
  const productWhere = finders.get('Product').mock.calls[0].arguments[0].where;
  assert.equal(productWhere.active, true);
  assert.equal(productWhere[Op.or][0].name[Op.iLike], '%coffee\\%\\_%');
});
