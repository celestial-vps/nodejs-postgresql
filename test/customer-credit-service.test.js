import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountingOpenItem } from '../src/config/models.js';
import { assertCustomerCreditAvailable } from '../src/services/customer-credit-service.js';

test('credit availability includes outstanding receivables and accepts an exact-limit sale', async (t) => {
  const originalFindAll = AccountingOpenItem.findAll;
  let query;
  AccountingOpenItem.findAll = async (options) => {
    query = options;
    return [
      { total: '50.00', settledAmount: '20.00' },
      { total: '40.00', settledAmount: '10.00' }
    ];
  };
  t.after(() => { AccountingOpenItem.findAll = originalFindAll; });

  const result = await assertCustomerCreditAvailable(
    { id: 'customer-1', creditLimit: '100.00' },
    '40.00',
    { id: 'transaction-1' },
    { requireConfiguredLimit: true }
  );

  assert.deepEqual(result, { outstanding: 6000, available: 4000 });
  assert.equal(query.where.customerId, 'customer-1');
  assert.equal(query.transaction.id, 'transaction-1');
});

test('credit availability rejects disabled or exceeded limits', async (t) => {
  const originalFindAll = AccountingOpenItem.findAll;
  AccountingOpenItem.findAll = async () => [{ total: '80.00', settledAmount: '0.00' }];
  t.after(() => { AccountingOpenItem.findAll = originalFindAll; });

  await assert.rejects(
    assertCustomerCreditAvailable({ id: 'customer-1', creditLimit: null }, '1.00', {}, {
      requireConfiguredLimit: true
    }),
    { code: 'CUSTOMER_CREDIT_NOT_ENABLED' }
  );
  await assert.rejects(
    assertCustomerCreditAvailable({ id: 'customer-1', creditLimit: '0.00' }, '1.00', {}, {
      requireConfiguredLimit: true
    }),
    { code: 'CUSTOMER_CREDIT_DISABLED' }
  );
  await assert.rejects(
    assertCustomerCreditAvailable({ id: 'customer-1', creditLimit: '100.00' }, '20.01', {}, {
      requireConfiguredLimit: true
    }),
    { code: 'CUSTOMER_CREDIT_LIMIT_EXCEEDED' }
  );
});
