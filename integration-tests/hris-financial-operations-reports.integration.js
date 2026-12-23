// Runs the HRIS financial-operations reports (raw SQL rewritten as model queries) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  HRBenefitPlan, HREmployee, HREmployeeBenefit, HREmployeePayoutAccount, HROvertimeRequest, HRPayrollLine, HRPayrollRun
} from '../src/config/models.js';
import { HrisFinancialOperationsRepository } from '../src/repositories/hris-financial-operations-repository.js';

const KEY = `IT${randomUUID().slice(0, 6)}`;
const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(() => sequelize.close());

test('HRIS financial operations: payroll anomalies, duplicate payout accounts, overtime patterns and benefit totals', async () => {
  const repository = new HrisFinancialOperationsRepository();
  await inRolledBackTransaction(async (transaction) => {
    const options = { transaction };
    const employees = [];
    for (let index = 1; index <= 6; index += 1) {
      employees.push(await HREmployee.create({
        id: randomUUID(), employeeCode: `${KEY}-${index}`, fullName: `IT Karyawan ${index}`, department: KEY, jobTitle: 'Staf', hireDate: '2024-01-01'
      }, options));
    }
    const line = (runId, employee, { gross, overtime = 0, deduction = 0, net }) => HRPayrollLine.create({
      payrollRunId: runId, employeeId: employee.id, baseSalary: gross, fixedAllowance: 0, overtimePay: overtime, unpaidAbsenceDeduction: 0, pph21: 0,
      bpjsHealthEmployee: 0, bpjsJhtEmployee: 0, bpjsJpEmployee: 0, otherDeduction: deduction, bpjsEmployerTotal: 0, grossPay: gross, netPay: net
    }, options);
    const history = await HRPayrollRun.create({ payrollMonth: '2091-01-01', status: 'approved', rulesSnapshot: {} }, options);
    const current = await HRPayrollRun.create({ payrollMonth: '2091-02-01', status: 'draft', rulesSnapshot: {} }, options);
    await line(history.id, employees[0], { gross: 100, overtime: 10, deduction: 5, net: 85 });
    await line(current.id, employees[0], { gross: 250, overtime: 20, deduction: 5, net: 125 });
    for (const employee of employees.slice(1, 5)) await line(current.id, employee, { gross: 50, net: 50 });
    await line(current.id, employees[5], { gross: 10, deduction: 10, net: 0 });

    const anomalies = await repository.payrollAnomalies({ runId: current.id }, transaction);
    assert.deepEqual(anomalies.map((row) => [row.employee_code, row.flags]), [
      [`${KEY}-1`, ['gross_pay_spike']],
      ...[2, 3, 4, 5].map((index) => [`${KEY}-${index}`, ['repeated_net_amount_review']]),
      [`${KEY}-6`, ['non_positive_net_pay']]
    ], 'overtime exactly double the average is not a spike');
    assert.equal(Number(anomalies[0].avg_gross), 100);
    assert.equal(anomalies[1].avg_gross, null, 'no approved history');

    const account = (employee) => HREmployeePayoutAccount.create({
      employeeId: employee.id, bankName: 'IT Bank', accountHolder: employee.fullName, encryptedAccountNumber: 'x', encryptionIv: 'iv', encryptionTag: 'tag', accountFingerprint: KEY
    }, options);
    await account(employees[1]);
    await account(employees[0]);
    const [duplicate] = (await repository.duplicatePayoutAccounts({}, transaction)).filter((row) => row.account_fingerprint === KEY);
    assert.deepEqual([duplicate.employee_count, duplicate.employee_codes], [2, [`${KEY}-1`, `${KEY}-2`]]);

    for (const day of ['2091-03-02', '2091-03-03', '2091-03-04', '2091-03-05']) {
      await HROvertimeRequest.create({ employeeId: employees[0].id, workDate: day, hours: 2, reason: 'IT', status: 'approved' }, options);
    }
    await HROvertimeRequest.create({ employeeId: employees[1].id, workDate: '2091-03-02', hours: 2, reason: 'IT', status: 'approved' }, options);
    const patterns = await repository.overtimePatterns({ from: '2091-03-01', to: '2091-03-31' }, transaction);
    assert.deepEqual(patterns.map((row) => [row.employee_code, row.overtime_days, Number(row.overtime_hours), row.months_with_overtime, row.branch_code]),
      [[`${KEY}-1`, 4, 8, 1, 'UNASSIGNED']]);

    const plan = await HRBenefitPlan.create({ id: randomUUID(), code: KEY, name: 'IT Plan', category: 'health', employerCost: 100, employeeCost: 25 }, options);
    for (const employee of employees.slice(0, 2)) {
      await HREmployeeBenefit.create({ id: randomUUID(), employeeId: employee.id, benefitPlanId: plan.id, effectiveFrom: '2091-01-01' }, options);
    }
    await HREmployeeBenefit.create({ id: randomUUID(), employeeId: employees[2].id, benefitPlanId: plan.id, effectiveFrom: '2091-01-01', effectiveTo: '2091-01-31' }, options);
    const invoice = await repository.createBenefitInvoiceEmployeeBenefits({ planId: plan.id, periodStart: '2091-02-01', periodEnd: '2091-02-28' }, transaction);
    assert.equal(invoice.total, '250.00', 'benefits that ended before the period are not billed');

    const raise = await repository.simulateRaise({ department: KEY, branchCode: null }, transaction);
    assert.deepEqual(raise, { headcount: 6, monthly_cost: '0.00' });
  });
});
