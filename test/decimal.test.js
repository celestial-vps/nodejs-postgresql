import test from 'node:test';
import assert from 'node:assert/strict';
import { multiplyDecimal } from '../src/utils/decimal.js';

test('multiplyDecimal is exact where floating point is not', () => {
  assert.equal(multiplyDecimal(100, 4, 0.85, 8, 8), '85.00000000');
  assert.equal(multiplyDecimal('0.1', 4, '3', 8, 8), '0.30000000');
  assert.equal(multiplyDecimal('999999999999.9999', 4, '99999999.99999999', 8, 8), '99999999999999980000.00000000');
});

test('multiplyDecimal rounds half away from zero like PostgreSQL round(numeric)', () => {
  assert.equal(multiplyDecimal('0.0001', 4, '0.00000005', 8, 8), '0.00000000');
  assert.equal(multiplyDecimal('1.0000', 4, '0.00000005', 8, 7), '0.0000001');
  assert.equal(multiplyDecimal('-1', 4, '0.00000005', 8, 7), '-0.0000001');
  assert.equal(multiplyDecimal('2', 0, '3', 0, 2), '6.00');
});

test('multiplyDecimal rejects malformed input and excess precision', () => {
  assert.throws(() => multiplyDecimal('1e3', 4, '1', 8, 8), TypeError);
  assert.throws(() => multiplyDecimal('1.00001', 4, '1', 8, 8), RangeError);
});

test('sumOfProducts sums exactly before rounding once', async () => {
  const { sumOfProducts } = await import('../src/utils/decimal.js');
  assert.equal(sumOfProducts([['10.000', '1000.00'], ['0.005', '1.00']], 3, 2, 2), '10000.01');
  assert.equal(sumOfProducts([], 3, 4, 2), '0.00');
});
