// Runs the POS shift-cash and analytics reports (raw SQL rewritten as model queries) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { PosExtendedRepository } from '../src/repositories/pos-extended-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createPosAnalyticsFixtures } from './support/pos-analytics-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('POS extended repository: shift cash, sales analytics and profitability reports', async () => {
  const repository = new PosExtendedRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const f = await createPosAnalyticsFixtures(user.id, t);
    assert.deepEqual(await repository.statementJsonbArrayElements({ shiftId: f.shift.id }, t), [{ total: '320.00' }], 'cash sale plus the cash tender of the mixed sale');
    assert.deepEqual(await repository.statementSaleReturns({ shiftId: f.shift.id }, t), [{ total: '100.00' }]);

    const byStatus = Object.fromEntries((await repository.getAnalyticsSales(f.window, t)).map((row) => [`${row.status}/${row.paymentMethod}`, row]));
    assert.deepEqual([byStatus['done/cash'].transactions, byStatus['done/cash'].total, byStatus['waiting/qris'].transactions], [2, '365.00', 1]);
    const top = await repository.getAnalyticsSaleItems(f.window, t);
    assert.deepEqual(top.map((row) => [row.sku, row.quantity, row.revenue]), [[f.material.sku, 5, '216.00'], [f.tool.sku, 3, '300.00']]);
    const [pair] = await repository.getAnalyticsSales2(f.window, t);
    assert.deepEqual([[pair.firstSku, pair.secondSku].sort(), pair.basketCount, pair.pairedUnits], [[f.material.sku, f.tool.sku].sort(), 2, 2]);
    const [voids] = await repository.getAnalyticsRequest(f.window, t);
    assert.deepEqual([voids.transactions, voids.voidedValue], [1, '60.00']);

    const categories = Object.fromEntries((await repository.getProfitabilityAnalyticsSaleItems(f.window, t)).map((row) => [row.category, row]));
    assert.deepEqual([categories.Alat.net_revenue, categories.Alat.cost_of_goods, categories.Alat.units_sold], ['280.00', '180.00', 3],
      'the 30 sale discount is spread over the lines of that sale');
    assert.equal(categories.Alat.branch_name, f.branch.name);
    const promotions = Object.fromEntries((await repository.getProfitabilityAnalyticsSales(f.window, t)).map((row) => [row.promotion_name, row]));
    assert.deepEqual([promotions[f.promotion.name].transactions, promotions['No promotion'].transactions], [1, 3]);
    const [returned] = await repository.getProfitabilityAnalyticsSaleReturns(f.window, t);
    assert.deepEqual([returned.reason, returned.category, returned.returns, returned.revenue_reversed, returned.restocked_cost], ['Rusak', 'Alat', 1, '90.00', '30.00']);
    const exchanges = await repository.getProfitabilityAnalyticsSaleExchanges(f.window, t);
    assert.deepEqual(exchanges.map((row) => [row.category, row.exchanges, row.returned_revenue, row.replacement_revenue]),
      [[ 'Bahan', 1, '0.00', '95.00'], ['Alat', 1, '90.00', '0.00']]);
    const [shift] = await repository.getProfitabilityAnalyticsCashierShifts(f.window, t);
    assert.deepEqual([shift.shift_id, shift.completed_sales, shift.sales_total, shift.missing_journals, shift.unbalanced_journals], [f.shift.id, 2, '390.50', 1, 0]);
  });
});
