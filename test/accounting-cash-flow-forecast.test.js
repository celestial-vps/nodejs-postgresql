import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountingJournalLine } from '../src/config/models.js';
import { createAccountingService } from '../src/services/accounting-service.js';

function createService() {
  return createAccountingService({
    db: { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } },
    cashFlowModels: {
      AccountingSetting: { async findByPk() { return { mappings: {} }; } },
      AccountingAccount: { async findAll() { return [{ id: '00000000-0000-4000-8000-000000000001' }]; } },
      AccountingOpenItem: {
        async findAll() {
          return [
            { kind: 'receivable', dueDate: '2026-12-03', total: '100.00', settledAmount: '0.00' },
            { kind: 'payable', dueDate: '2026-12-10', total: '200.00', settledAmount: '0.00' }
          ];
        }
      }
    }
  });
}

test('cash flow forecast combines cash balance, due items, and historical daily baselines', async (t) => {
  // The cash balance is one aggregate row; the history is grouped per source type.
  t.mock.method(AccountingJournalLine, 'findAll', async ({ group }) => (group
    ? [
        { sourceType: 'pos_sale', inflow: '9000.00', outflow: '0.00' },
        { sourceType: 'operating_expense', inflow: '0.00', outflow: '4500.00' }
      ]
    : [{ balance: '1000.00' }]));
  const forecast = await createService().forecastCashFlow({
    asOf: '2026-12-01',
    horizonDays: 14
  });

  assert.equal(forecast.openingBalance, '1000.00');
  assert.equal(forecast.buckets.length, 2);
  assert.equal(forecast.buckets[0].receivables, '100.00');
  assert.equal(forecast.buckets[0].estimatedSalesInflow, '700.00');
  assert.equal(forecast.buckets[0].estimatedOperatingOutflow, '350.00');
  assert.equal(forecast.buckets[0].closingBalance, '1450.00');
  assert.equal(forecast.buckets[1].payables, '200.00');
  assert.equal(forecast.projectedEndingBalance, '1600.00');
});

test('cash flow forecast rejects invalid horizons before reading financial data', async () => {
  await assert.rejects(
    createService().forecastCashFlow({ asOf: '2026-12-01', horizonDays: 366 }),
    { code: 'INVALID_CASH_FLOW_FORECAST_RANGE' }
  );
});

test('financial scenarios reject assumptions outside supported percentage ranges', async () => {
  await assert.rejects(
    createService().simulateFinancialScenario({
      asOf: '2026-12-01',
      horizonDays: 30,
      salesChangePercent: 501
    }),
    { code: 'INVALID_FINANCIAL_SCENARIO' }
  );
});
