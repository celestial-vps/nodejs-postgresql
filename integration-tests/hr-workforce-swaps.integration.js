// Runs the shift swap reads and roster inserts of the workforce planning repository (raw SQL rewritten as model
// calls) against the migrated schema. Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { HrWorkforcePlanningRepository } from '../src/repositories/hr-workforce-planning-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createShiftSwapFixtures } from './support/shift-swap-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('workforce planning repository: swap options, manager-scoped swap requests and roster inserts', async () => {
  const repository = new HrWorkforcePlanningRepository();
  const manager = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const f = await createShiftSwapFixtures(manager.id, t);
    const options = await repository.listSwapOptions({ employeeId: f.ana.id, from: '2000-01-01', to: '2999-12-31' }, t);
    assert.deepEqual(options.map((row) => [row.workDate, row.targetName, row.targetShift]),
      [[f.day1, 'IT Budi', f.evening.name], [f.day2, 'IT Budi', f.evening.name]], 'checked-in and inactive colleagues are not offered');
    assert.deepEqual(await repository.listSwapOptions({ employeeId: f.citra.id, from: '2000-01-01', to: '2999-12-31' }, t), [], 'a started shift cannot be swapped');

    const managed = await repository.listSwapRequests({ userId: manager.id, isAdmin: false }, t);
    assert.deepEqual(managed.map((row) => [row.id, row.requesterName, row.targetName, row.branchCode]), [[f.anaRequest.id, 'IT Ana', 'IT Budi', f.branch.code]],
      'managers only see requests of the employees they manage');
    const all = (await repository.listSwapRequests({ userId: null, isAdmin: true }, t)).filter((row) => row.branchId === f.branch.id);
    assert.equal(all.length, 2);

    const roster = [
      { id: randomUUID(), employeeId: f.ana.id, shiftId: f.evening.id, branchId: f.branch.id, workDate: f.day1, userId: manager.id, notes: 'IT' },
      { id: randomUUID(), employeeId: f.citra.id, shiftId: f.morning.id, branchId: f.branch.id, workDate: f.day2, userId: manager.id, notes: 'IT' },
      { id: randomUUID(), employeeId: f.citra.id, shiftId: f.evening.id, branchId: f.branch.id, workDate: f.day2, userId: manager.id, notes: 'IT duplikat' }
    ];
    const created = await repository.statementInsertShiftAssignments(roster, t);
    assert.deepEqual(created, [{ id: roster[1].id }], 'existing schedules and duplicates in the batch are skipped');
    const requirements = [0, 1].map((dayOfWeek) => ({ id: randomUUID(), branchId: f.branch.id, shiftId: f.morning.id, dayOfWeek, requiredCount: 2, userId: manager.id }));
    assert.equal((await repository.statementInsertShiftStaffingRequirements(requirements, t)).length, 2);
    assert.deepEqual(await repository.statementInsertShiftStaffingRequirements(requirements.map((row) => ({ ...row, id: randomUUID() })), t), []);
  });
});
