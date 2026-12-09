import test from 'node:test';
import assert from 'node:assert/strict';
import { requestSchemas } from '../src/dto/request-schemas.js';

test('period reopening requires a bounded non-empty reason', () => {
  assert.ok(requestSchemas.accountingPeriodReopen.validate({ reason: 'Koreksi jurnal bulan berjalan' }).error === undefined);
  assert.ok(requestSchemas.accountingPeriodReopen.validate({ reason: '   ' }).error);
  assert.ok(requestSchemas.accountingPeriodReopen.validate({ reason: 'x'.repeat(501) }).error);
});

test('cash flow forecast accepts bounded horizons and valid as-of dates', () => {
  const valid = requestSchemas.accountingCashForecastQuery.validate({
    asOf: '2026-12-09',
    horizonDays: 180
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.horizonDays, 180);
  assert.ok(requestSchemas.accountingCashForecastQuery.validate({ asOf: '2026-02-30' }).error);
  assert.ok(requestSchemas.accountingCashForecastQuery.validate({ horizonDays: 366 }).error);
});

test('financial scenario query validates bounded assumptions and applies defaults', () => {
  const valid = requestSchemas.accountingFinancialScenarioQuery.validate({
    salesChangePercent: 20,
    priceChangePercent: -5,
    expenseChangePercent: 10
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.horizonDays, 90);
  assert.equal(valid.value.salesChangePercent, 20);
  assert.ok(requestSchemas.accountingFinancialScenarioQuery.validate({ priceChangePercent: -101 }).error);
  assert.ok(requestSchemas.accountingFinancialScenarioQuery.validate({ expenseChangePercent: 501 }).error);
});

test('customer RFM query accepts only valid as-of dates', () => {
  assert.equal(requestSchemas.customerRfmQuery.validate({ asOf: '2026-12-09' }).error, undefined);
  assert.ok(requestSchemas.customerRfmQuery.validate({ asOf: '2026-02-30' }).error);
});
