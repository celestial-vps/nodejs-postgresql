import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSale } from '../src/utils/money.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

// Sale columns are numeric(19,2); a single B2B sale above Rp100 juta must be accepted end to end.
test('sale totals above 99,999,999.99 are calculated exactly', () => {
  const totals = calculateSale({
    items: [{ salePrice: '150000000.00', quantity: 2 }],
    discount: { type: 'amount', value: '0' },
    taxRate: '11',
    amountPaid: '333000000.00'
  });
  assert.equal(totals.subtotal, '300000000.00');
  assert.equal(totals.taxAmount, '33000000.00');
  assert.equal(totals.total, '333000000.00');
  assert.equal(totals.changeDue, '0.00');
});

test('sale totals above 999,999,999,999.99 are still rejected', () => {
  assert.throws(() => calculateSale({
    items: [{ salePrice: '600000000000.00', quantity: 2 }],
    discount: { type: 'amount', value: '0' },
    taxRate: '0',
    amountPaid: '0'
  }), RangeError);
});

test('product prices above Rp100 juta pass request validation, beyond the limit fail', () => {
  const schema = Object.values(requestSchemas).find((candidate) => {
    const keys = candidate?.describe?.().keys;
    return keys && 'salePrice' in keys && 'costPrice' in keys && 'sku' in keys;
  });
  assert.ok(schema, 'product schema with salePrice/costPrice/sku exists');
  const pick = (value) => schema.extract('salePrice').validate(value);
  assert.equal(pick('250000000.00').error, undefined);
  assert.ok(pick('1000000000000.00').error);
});
