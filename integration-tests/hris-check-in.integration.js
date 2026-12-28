import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { HRShiftAssignment, HRShiftTemplate } from '../src/config/models.js';
import { hrisService } from '../src/services/hris-service.js';
import { createUser, deleteFixtures } from './helpers.js';

// Self-service check-in against a real database. The shift lookup joins the shift template and locks the
// assignment; a plain FOR UPDATE on that LEFT JOIN is rejected by PostgreSQL, so this path needs a real query.
const employeeIds = [];
const shiftIds = [];

const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

async function employeeUser() {
  const user = await createUser('kasir');
  const id = randomUUID();
  await sequelize.query(`INSERT INTO hr_employees(id, employee_code, full_name, department, job_title, hire_date, user_id, created_at, updated_at)
    VALUES (:id, :code, 'IT Absensi', 'Toko', 'Kasir', '2024-01-01', :userId, now(), now())`,
  { replacements: { id, code: `IT-${id.slice(0, 8)}`, userId: user.id } });
  employeeIds.push(id);
  return { user, employeeId: id };
}

after(async () => {
  if (employeeIds.length) {
    const replacements = { employeeIds, shiftIds: shiftIds.length ? shiftIds : [randomUUID()] };
    await sequelize.query('DELETE FROM hr_attendance_records WHERE employee_id IN (:employeeIds)', { replacements });
    await sequelize.query('DELETE FROM hr_shift_assignments WHERE employee_id IN (:employeeIds)', { replacements });
    await sequelize.query('DELETE FROM hr_shift_templates WHERE id IN (:shiftIds)', { replacements });
    await sequelize.query('DELETE FROM hr_employees WHERE id IN (:employeeIds)', { replacements });
  }
  await deleteFixtures();
  await sequelize.close();
});

test('check-in with a shift assigned for today records attendance linked to that shift', async () => {
  const { user, employeeId } = await employeeUser();
  // Starts now (Jakarta time) with the maximum grace, so the check-in below is on time.
  const startTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const shift = await HRShiftTemplate.create({
    id: randomUUID(), name: `IT Shift ${employeeId.slice(0, 6)}`, startTime, endTime: '23:59', breakMinutes: 0, graceMinutes: 240, active: true
  });
  shiftIds.push(shift.id);
  const assignment = await HRShiftAssignment.create({ id: randomUUID(), employeeId, shiftId: shift.id, workDate: jakartaToday() });

  const record = await hrisService.checkIn(user.id, null);
  assert.equal(record.status, 'present');
  assert.equal(record.shiftAssignmentId, assignment.id);
  await assert.rejects(hrisService.checkIn(user.id, null), (error) => error.code === 'HR_ALREADY_CHECKED_IN');
});

test('check-in without a shift for today still records attendance', async () => {
  const { user } = await employeeUser();
  const record = await hrisService.checkIn(user.id, null);
  assert.equal(record.status, 'present');
  assert.equal(record.shiftAssignmentId, null);
});
