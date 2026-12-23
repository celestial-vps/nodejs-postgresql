// Runs the payroll finance reads of the HRIS finance repository (raw SQL rewritten as model queries) against the
// migrated schema. Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { HRWorkforceBudget } from '../src/config/models.js';
import { HrisFinanceRepository } from '../src/repositories/hris-finance-repository.js';
import { createPayrollFixtures } from './support/payroll-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(() => sequelize.close());

test('HRIS finance repository: payroll run rows, payments, period comparison, budgets', async () => {
  const repository = new HrisFinanceRepository();
  await inRolledBackTransaction(async (t) => {
    const f = await createPayrollFixtures(t);
    const [draft] = [f.runs[2]];
    const rows = await repository.json({ runId: draft.id }, t);
    assert.deepEqual(rows.map((row) => [row.employee_code, row.payroll_run_id, row.payroll_month, row.status]),
      f.employees.map((staff) => [staff.employeeCode, draft.id, '2093-03-01', 'draft']));
    assert.notEqual(rows[0].id, draft.id, 'line columns win over run columns with the same name');
    assert.deepEqual(await repository.json({ runId: randomUUID() }, t), []);

    assert.deepEqual(await repository.postPayrollLines({ runId: draft.id }, t), { pph21: '10.50', bpjs_employee: '12.00', bpjs_employer: '12.75', other_deduction: '6.00' });
    assert.deepEqual((await repository.getPayments({ runId: draft.id }, t)).map((row) => [row.employee_code, row.status, row.reference]),
      [[f.employees[0].employeeCode, 'paid', 'TRF-1'], [f.employees[1].employeeCode, 'failed', null], [f.employees[2].employeeCode, 'pending', null]]);
    assert.deepEqual(await repository.lockCloseChecklistPayrollLines({ runId: draft.id }, t), { count: 2 });
    assert.deepEqual(await repository.journalReconciliationAccountingJournalLines({ journalId: f.journal.id }, t),
      [{ account_code: f.expense.code, debit: '300.50', credit: '0.00' }, { account_code: f.payable.code, debit: '0.00', credit: '300.50' }]);

    const periods = (await repository.comparePeriods({ from: '2093-01-01', to: '2093-12-31' }, t)).filter((row) => row.payroll_month.startsWith('2093'));
    assert.deepEqual(periods.map((row) => [row.payroll_month, row.employer_contribution_total]), [['2093-01-01', '12.75'], ['2093-02-01', '12.75']], 'approved runs only');
    const actuals = (await repository.getBudgetActuals({ from: '2093-01-01', to: '2093-01-31' }, t)).filter((row) => row.department === f.department);
    assert.deepEqual(actuals.map((row) => [row.branch_code, row.cost_center_code, row.headcount, row.labor_cost]),
      [['JKT', f.department, 2, '218.50'], ['UNASSIGNED', 'CC-1', 1, '109.25']]);

    const budget = (payrollBudget) => ({ id: randomUUID(), periodStart: '2093-01-01', periodEnd: '2093-06-30', branchCode: 'JKT', department: f.department,
      costCenterCode: f.department, payrollBudget, headcountBudget: 3, trainingBudget: 0, recruitmentBudget: 0, actorId: null });
    const updated = await repository.saveBudget(budget(2000), t);
    assert.deepEqual([updated.id, updated.payroll_budget, updated.period_end], [f.budget.id, '2000.00', '2093-06-30']);
    await HRWorkforceBudget.update({ approved: true }, { where: { id: f.budget.id }, transaction: t });
    assert.equal(await repository.saveBudget(budget(3000), t), null, 'an approved budget is not changed');
    const created = await repository.saveBudget({ ...budget(50), branchCode: 'SBY' }, t);
    assert.deepEqual([created.branch_code, created.payroll_budget, created.approved], ['SBY', '50.00', false]);
  });
});
