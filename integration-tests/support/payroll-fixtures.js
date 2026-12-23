// Fixture data for payroll finance reports: two approved monthly runs and a draft run with lines for three employees,
// payment statuses, a posted journal and a workforce budget. Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import {
  AccountingAccount, AccountingJournal, AccountingJournalLine, HREmployee, HRPayrollLine, HRPayrollPaymentStatus, HRPayrollRun, HRWorkforceBudget
} from '../../src/config/models.js';

export async function createPayrollFixtures(transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const employee = (index, branchCode, costCenterCode) => HREmployee.create({
    id: randomUUID(), employeeCode: `IT${key}-${index}`, fullName: `IT Karyawan ${index}`, department: `IT${key}`, jobTitle: 'Staf', hireDate: '2024-01-01',
    branchCode, costCenterCode
  }, options);
  const employees = [await employee(1, 'JKT', null), await employee(2, null, 'CC-1'), await employee(3, 'JKT', null)];
  const run = (payrollMonth, status) => HRPayrollRun.create({ payrollMonth, status, rulesSnapshot: {}, employeeCount: 3, grossTotal: 300, deductionTotal: 30, netTotal: 270 }, options);
  const runs = [await run('2093-01-01', 'approved'), await run('2093-02-01', 'approved'), await run('2093-03-01', 'draft')];
  for (const [runIndex, payrollRun] of runs.entries()) {
    for (const [index, staff] of employees.entries()) {
      await HRPayrollLine.create({
        payrollRunId: payrollRun.id, employeeId: staff.id, baseSalary: 100, fixedAllowance: 0, overtimePay: index * 5, unpaidAbsenceDeduction: 0,
        pph21: 3.5, bpjsHealthEmployee: 1, bpjsJhtEmployee: 2, bpjsJpEmployee: 1, otherDeduction: runIndex, bpjsEmployerTotal: 4.25,
        grossPay: 100 + index * 5, netPay: 90 + index
      }, options);
    }
  }
  await HRPayrollPaymentStatus.create({ payrollRunId: runs[2].id, employeeId: employees[0].id, status: 'paid', reference: 'TRF-1', paidAt: new Date() }, options);
  await HRPayrollPaymentStatus.create({ payrollRunId: runs[2].id, employeeId: employees[1].id, status: 'failed', note: 'tolak' }, options);
  const account = (suffix) => AccountingAccount.create({ code: `5${key}${suffix}`, name: `IT Payroll ${suffix}`, type: 'expense', normalBalance: 'debit' }, options);
  const [expense, payable] = [await account('1'), await account('2')];
  const journal = await AccountingJournal.create({ entryDate: '2093-03-31', description: 'IT payroll' }, options);
  await AccountingJournalLine.bulkCreate([
    { journalId: journal.id, accountId: expense.id, debit: 200, credit: 0 },
    { journalId: journal.id, accountId: expense.id, debit: 100.5, credit: 0 },
    { journalId: journal.id, accountId: payable.id, debit: 0, credit: 300.5 }
  ], options);
  const budget = await HRWorkforceBudget.create({
    id: randomUUID(), periodStart: '2093-01-01', periodEnd: '2093-12-31', branchCode: 'JKT', department: `IT${key}`, costCenterCode: `IT${key}`, payrollBudget: 1000
  }, options);
  return { key, employees, runs, journal, expense, payable, budget, department: `IT${key}` };
}
