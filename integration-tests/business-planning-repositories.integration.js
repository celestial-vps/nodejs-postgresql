// Runs the business-planning repository (raw SQL rewritten as model queries) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { BusinessPlanningRepository } from '../src/repositories/business-planning-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createBusinessPlanningFixtures } from './support/business-planning-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('business-planning repository: baselines, margins, scenarios, reviews and opening progress', async () => {
  const repository = new BusinessPlanningRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const f = await createBusinessPlanningFixtures(user.id, t);
    const north = await repository.createSales({ baselineMonths: 3, branchId: f.north.id, branchIds: null }, t);
    assert.deepEqual(north.map((row) => [row.revenue, row.cost_of_goods, row.transactions]), [['50.00', '20.00', 1], ['180.00', '130.00', 1]],
      'oldest month first; the current month is not part of the baseline');
    assert.deepEqual((await repository.createSales({ baselineMonths: 3, branchId: null, branchIds: [f.south.id] }, t)).map((row) => row.revenue), ['300.00']);
    assert.deepEqual(await repository.createSales({ baselineMonths: 3, branchId: null, branchIds: [] }, t), []);
    const top = await repository.createSaleItems({ baselineMonths: 3, branchId: f.north.id, branchIds: null }, t);
    assert.deepEqual(top.map((row) => [row.sku, row.revenue]), [[f.food.sku, '140.00'], [f.tool.sku, '90.00']], 'revenue less the discount share');
    const categories = await repository.createSaleItems2({ baselineMonths: 3, branchId: null, branchIds: [f.north.id, f.south.id] }, t);
    assert.deepEqual(categories.map((row) => [row.branchName, row.category, row.revenue]).sort(),
      [[f.north.name, 'Alat', '90.00'], [f.north.name, 'Makanan', '140.00'], [f.south.name, 'Alat', '300.00']]);
    assert.ok((await repository.createProducts({ minimumMarginPct: 20 }, t)).some((row) => row.sku === f.tool.sku && row.marginPct === '10.00'));

    const id = randomUUID();
    await repository.createInsertBusinessPlanningScenarios({
      id, branchId: f.north.id, name: 'IT Skenario', baselineMonths: 3, projectionMonths: 6, periodStart: '2091-01-01',
      assumptions: JSON.stringify({ openingBudget: '1500.50' }), baseline: '{}', projections: '[]', snapshot: '{}',
      riskSummary: JSON.stringify([{ code: 'ASSUMPTIONS_REVIEW_OVERDUE' }, { code: 'LOW_MARGIN' }]), reviewDueAt: '2091-01-15', plannedOpeningDate: null, actorId: user.id
    }, t);
    assert.equal((await repository.getScenario({ id, branchIds: [f.north.id] }, t))[0].branch_id, f.north.id);
    assert.deepEqual(await repository.getScenario({ id, branchIds: [f.south.id] }, t), []);
    assert.ok((await repository.list({ branchIds: [f.north.id], limit: 10 }, t)).some((row) => row.id === id && row.riskSummary.length === 2));

    const [reviewed] = await repository.review({ id, hasReviewDueAt: false, reviewDueAt: null, hasReviewNote: true, reviewNote: 'cek', actorId: user.id }, t);
    assert.deepEqual([reviewed.reviewDueAt, reviewed.reviewNote, reviewed.lastReviewedAt instanceof Date], ['2091-01-15', 'cek', true], 'an omitted due date is kept');
    assert.deepEqual((await repository.getScenario({ id, branchIds: null }, t))[0].risk_summary, [{ code: 'LOW_MARGIN' }], 'the overdue-review risk is cleared');
    assert.deepEqual(await repository.review({ id: randomUUID(), hasReviewDueAt: false, hasReviewNote: false, actorId: user.id }, t), []);

    const [progress] = await repository.updateOpeningProgress({ id, openingStage: 'renovation', hasActualOpeningDate: false, actualOpeningDate: null,
      hasActualStartupCapital: true, actualStartupCapital: 1000, note: '' }, t);
    assert.deepEqual([progress.openingStage, progress.openingBudget, progress.actualStartupCapital, progress.actualOpeningDate], ['renovation', '1500.50', '1000.00', null]);
    assert.equal((await repository.getScenario({ id, branchIds: null }, t))[0].review_note, 'cek', 'an empty note keeps the review note');
  });
});
