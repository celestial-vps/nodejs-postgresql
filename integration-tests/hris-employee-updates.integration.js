// Runs HRIS employee writes and lists whose SQL was rewritten as model calls: compensation changes applied before a
// payroll run, payout account change requests, the employee directory and self-service profile updates.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { HRCompensationChangeRequest, HREmployee, HRPayoutAccountChangeRequest } from '../src/config/models.js';
import { HrisEmployeeExperienceRepository } from '../src/repositories/hris-employee-experience-repository.js';
import { HrisRepository } from '../src/repositories/hris-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createShiftSwapFixtures } from './support/shift-swap-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('HRIS employee updates: compensation changes, payout change list, directory and profile fields', async () => {
  const hris = new HrisRepository();
  const experience = new HrisEmployeeExperienceRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const options = { transaction: t };
    const f = await createShiftSwapFixtures(user.id, t);
    const change = (employee, newSalary, effectiveDate, status = 'approved') => HRCompensationChangeRequest.create({
      id: randomUUID(), employeeId: employee.id, oldSalary: 0, newSalary, newAllowance: 10, effectiveDate, reason: 'IT', status, requestedBy: user.id
    }, options);
    await change(f.ana, 1000, '2090-01-01');
    await change(f.ana, 1500, '2090-02-01');
    await change(f.ana, 9999, '2090-12-01');
    await change(f.budi, 7777, '2090-01-01', 'pending');
    const [, { rowCount }] = await hris.createPayrollRunUpdateEmployees({ startDate: '2090-03-01' }, t);
    assert.ok(rowCount >= 1);
    const [ana, budi] = [await HREmployee.findByPk(f.ana.id, options), await HREmployee.findByPk(f.budi.id, options)];
    assert.deepEqual([ana.monthlyBaseSalary, ana.monthlyFixedAllowance, budi.monthlyBaseSalary], ['1500.00', '10.00', '0.00'],
      'the latest approved change effective by the start date wins; pending changes are ignored');

    const requestFor = (employee, status) => HRPayoutAccountChangeRequest.create({
      id: randomUUID(), employeeId: employee.id, bankName: 'IT Bank', accountHolder: employee.fullName, encryptedAccountNumber: 'x', encryptionIv: 'iv',
      encryptionTag: 'tag', accountFingerprint: randomUUID().replace(/-/g, ''), reason: 'IT ganti', status, requestedBy: user.id
    }, options);
    const pending = await requestFor(f.ana, 'pending');
    await requestFor(f.budi, 'rejected');
    const listed = (await hris.listPayoutAccountChanges({ status: 'pending' }, t)).filter((row) => row.employee_code.startsWith(f.ana.employeeCode.split('-')[0]));
    assert.deepEqual(listed.map((row) => [row.id, row.full_name, row.status]), [[pending.id, 'IT Ana', 'pending']]);
    assert.equal((await hris.listPayoutAccountChanges({ status: 'all' }, t)).filter((row) => [f.ana.id, f.budi.id].includes(row.employee_id)).length, 2);

    const [directoryRow] = await experience.offsetEmployees({ search: f.ana.employeeCode, pattern: `%${f.ana.employeeCode}%`, branchId: null, status: null, limit: 5, offset: 0 }, t);
    assert.deepEqual([directoryRow.fullName, directoryRow.managerName, directoryRow.positionTitle], ['IT Ana', 'IT Manajer', 'IT Kasir']);
    assert.deepEqual(await experience.statement({ field: 'phone', value: '0812', employeeId: f.ana.id }, t), [[], { rowCount: 1 }]);
    assert.equal((await HREmployee.findByPk(f.ana.id, options)).phone, '0812');
    await assert.rejects(experience.statement({ field: 'monthly_base_salary', value: 1, employeeId: f.ana.id }, t), /Unsupported profile field/);
  });
});
