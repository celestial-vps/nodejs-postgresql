// Fixture data for shift swaps: a branch with two shift templates, four employees scheduled on two future days (one
// of them already checked in), a manager assignment and swap requests. Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import { sequelize } from '../../src/config/database.js';
import {
  HRAttendanceRecord, HREmployee, HREmployeeAssignment, HRPosition, HRShiftAssignment, HRShiftSwapRequest, HRShiftTemplate, StoreBranch
} from '../../src/config/models.js';

export async function createShiftSwapFixtures(managerUserId, transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const branch = await StoreBranch.create({ code: `IT-${key}`, name: `IT Cabang Shift ${key}` }, options);
  const template = (name, startTime, endTime) => HRShiftTemplate.create({ name: `IT ${name} ${key}`, startTime, endTime }, options);
  const [morning, evening] = [await template('Pagi', '07:00', '15:00'), await template('Sore', '15:00', '23:00')];
  const employee = (name, userId = null) => HREmployee.create({
    id: randomUUID(), employeeCode: `${key}-${name}`, fullName: `IT ${name}`, department: 'IT', jobTitle: 'Staf', hireDate: '2024-01-01', userId
  }, options);
  const [manager, ana, budi, citra, dodi] = [await employee('Manajer', managerUserId), await employee('Ana'), await employee('Budi'), await employee('Citra'), await employee('Dodi')];
  await dodi.update({ status: 'inactive' }, options);
  const [day1, day2] = await sequelize.query(`SELECT (CURRENT_DATE + 3)::text AS d1, (CURRENT_DATE + 4)::text AS d2`, { type: 'SELECT', transaction })
    .then(([row]) => [row.d1, row.d2]);
  const assign = (staff, shift, workDate) => HRShiftAssignment.create({ employeeId: staff.id, shiftId: shift.id, branchId: branch.id, workDate }, options);
  const anaDay1 = await assign(ana, morning, day1);
  const budiDay1 = await assign(budi, evening, day1);
  const citraDay1 = await assign(citra, evening, day1);
  await assign(dodi, evening, day1);
  const anaDay2 = await assign(ana, morning, day2);
  const budiDay2 = await assign(budi, evening, day2);
  await HRAttendanceRecord.create({ employeeId: citra.id, attendanceDate: day1, shiftAssignmentId: citraDay1.id, checkInAt: new Date(), status: 'present' }, options);
  const orgUnitId = randomUUID();
  await sequelize.query('INSERT INTO hr_org_units(id,code,name) VALUES (:id,:code,:name)', { replacements: { id: orgUnitId, code: key, name: 'IT Unit' }, transaction });
  const position = await HRPosition.create({ id: randomUUID(), code: key, title: 'IT Kasir' }, options);
  await HREmployeeAssignment.create({ id: randomUUID(), employeeId: ana.id, orgUnitId, positionId: position.id, managerEmployeeId: manager.id, effectiveFrom: '2020-01-01' }, options);
  const request = (requester, own, target, reason) => HRShiftSwapRequest.create({
    id: randomUUID(), requesterEmployeeId: requester.id, requesterAssignmentId: own.id, targetAssignmentId: target.id, reason
  }, options);
  const anaRequest = await request(ana, anaDay1, budiDay1, 'IT tukar Ana');
  const budiRequest = await request(budi, budiDay2, anaDay2, 'IT tukar Budi');
  return { branch, morning, evening, manager, ana, budi, citra, dodi, day1, day2, anaDay1, budiDay1, citraDay1, anaDay2, budiDay2, anaRequest, budiRequest };
}
