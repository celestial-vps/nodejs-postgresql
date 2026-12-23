// Runs the branch dashboard, daily close, budget and operating-cost reports (raw SQL rewritten as model queries)
// against the migrated schema. Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { BranchOperatingExpense, InventoryBalance, InventoryLocation, PosCashHandoff, StoreBranch } from '../src/config/models.js';
import { BranchBudgetRepository } from '../src/repositories/branch-budget-repository.js';
import { BranchDailyCloseRepository } from '../src/repositories/branch-daily-close-repository.js';
import { BranchOperatingCostRepository } from '../src/repositories/branch-operating-cost-repository.js';
import { BranchSqlRepository } from '../src/repositories/branch-sql-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createPosAnalyticsFixtures } from './support/pos-analytics-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('branch reports: dashboard figures, daily close checks, budget actuals and monthly operating costs', async () => {
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const options = { transaction: t };
    const f = await createPosAnalyticsFixtures(user.id, t);
    const other = await StoreBranch.create({ code: `IT-O${randomUUID().slice(0, 5)}`, name: 'IT Cabang Lain' }, options);
    for (const [branchId, category, amount, expenseDate] of [[f.branch.id, 'rent', 100.5, '2092-01-05'], [f.branch.id, 'rent', 20, '2092-01-20'],
      [f.branch.id, 'utilities', 7, '2092-02-01'], [other.id, 'rent', 3, '2092-01-05']]) {
      await BranchOperatingExpense.create({ branchId, category, description: 'IT biaya', amount, expenseDate }, options);
    }
    await PosCashHandoff.create({ id: randomUUID(), fromUserId: user.id, safeReference: 'IT-SAFE', amount: 55.5, branchId: f.branch.id }, options);
    const location = await InventoryLocation.create({ id: randomUUID(), warehouseId: f.warehouse.id, code: `IT-${randomUUID().slice(0, 6)}`, name: 'IT Rak', locationType: 'storage' }, options);
    await InventoryBalance.create({ itemType: 'product', productId: f.tool.id, locationId: location.id, onHand: '10.500', reserved: '2.250', averageCost: '100.0000' }, options);
    const today = new Date().toISOString().slice(0, 10);

    const dashboard = new BranchSqlRepository();
    const [sales] = await dashboard.statementSales({ branchIds: [f.branch.id], from: today, to: today }, t);
    assert.deepEqual([sales.saleCount, sales.salesTotal, sales.voidedCount, sales.averageTransactionMinutes], [3, '485.50', 1, null]);
    assert.deepEqual(await dashboard.statementInventoryBalances({ branchIds: [f.branch.id] }, t),
      [{ branchId: f.branch.id, stockLines: 1, availableUnits: '8.250', inventoryValue: '825.00' }]);
    assert.deepEqual((await dashboard.statementBranchOperatingExpenses({ branchIds: [f.branch.id, other.id], from: '2092-01-01', to: '2092-01-31' }, t))
      .map((row) => [row.branchId, row.operatingExpenses]).sort(), [[f.branch.id, '120.50'], [other.id, '3.00']].sort());

    const close = new BranchDailyCloseRepository();
    assert.deepEqual(await close.aggregateCloseChecksJsonbArrayElements({ branchId: f.branch.id, businessDate: today }, t), [{
      completedTransactions: 3, waitingTransactions: 1, failedTransactions: 0, salesTotal: '485.50', cashSalesTotal: '415.00', nonCashSalesTotal: '70.50'
    }], 'cash sales in full plus the cash tender of the mixed sale');
    assert.deepEqual(await close.aggregateCloseChecksPosCashHandoffs({ branchId: f.branch.id, businessDate: today }, t), [{ pendingHandoffs: 1, pendingHandoffAmount: '55.50' }]);
    const [shifts] = await close.aggregateCloseChecksCashierShifts({ branchId: f.branch.id, businessDate: today }, t);
    assert.deepEqual([shifts.openShifts, shifts.expectedCash], [0, '0.00']);

    const actuals = await new BranchBudgetRepository().report({ start: '2092-01-01', endExclusive: '2092-02-01', branchId: f.branch.id, branchIds: null }, t);
    assert.deepEqual(actuals.map((row) => [row.category, row.actual, row.branchCode]), [['rent', '120.50', f.branch.code]]);
    const monthly = await new BranchOperatingCostRepository().statement({ from: '2092-01-01', to: '2092-12-31', branchId: null, branchIds: [f.branch.id] }, t);
    assert.deepEqual(monthly.map((row) => [row.month, row.category, row.entryCount, row.total]), [['2092-01', 'rent', 2, '120.50'], ['2092-02', 'utilities', 1, '7.00']]);
  });
});
