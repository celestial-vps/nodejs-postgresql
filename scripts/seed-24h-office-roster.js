import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../src/config/database.js';
import { HREmployee, HRLeaveRequest, HRShiftAssignment, HRShiftTemplate, StoreBranch } from '../src/config/models.js';

const startDate = process.env.SHIFT_ROSTER_START_DATE
  ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new Error('SHIFT_ROSTER_START_DATE must use YYYY-MM-DD format.');
const start = new Date(`${startDate}T00:00:00.000Z`);
if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== startDate) throw new Error('Roster start date is invalid.');
const dates = Array.from({ length: 7 }, (_, index) => {
  const day = new Date(start);
  day.setUTCDate(day.getUTCDate() + index);
  return day.toISOString().slice(0, 10);
});
const shiftNames = [
  'Kantor 24 Jam - Pagi (07.00-15.00)',
  'Kantor 24 Jam - Sore (15.00-23.00)',
  'Kantor 24 Jam - Malam (23.00-07.00)'
];

try {
  await sequelize.authenticate();
  const branch = await StoreBranch.findOne({ where: { code: 'MAIN', active: true } });
  if (!branch) throw new Error('Active MAIN branch was not found.');
  const employees = await HREmployee.findAll({ where: { status: 'active' }, attributes: ['id', 'employeeCode', 'fullName'], order: [['employeeCode', 'ASC']] });
  if (!employees.length) throw new Error('No active employees were found.');
  const shifts = await HRShiftTemplate.findAll({ where: { name: { [Op.in]: shiftNames }, active: true } });
  if (shifts.length !== shiftNames.length) throw new Error('Run db:seed-24h-shifts before creating the roster.');
  const shiftByName = new Map(shifts.map((shift) => [shift.name, shift]));
  const orderedShifts = shiftNames.map((name) => shiftByName.get(name));
  const approvedLeaves = await HRLeaveRequest.findAll({
    where: { status: 'approved', startDate: { [Op.lte]: dates.at(-1) }, endDate: { [Op.gte]: dates[0] } },
    attributes: ['employeeId', 'startDate', 'endDate']
  });
  const leaveByEmployee = new Map();
  for (const leave of approvedLeaves) {
    const employeeLeaves = leaveByEmployee.get(leave.employeeId) ?? new Set();
    dates.filter((date) => date >= leave.startDate && date <= leave.endDate).forEach((date) => employeeLeaves.add(date));
    leaveByEmployee.set(leave.employeeId, employeeLeaves);
  }

  const assignmentsBefore = await HRShiftAssignment.count({ where: { workDate: { [Op.between]: [dates[0], dates.at(-1)] } } });
  await sequelize.transaction(async (transaction) => {
    for (const [employeeIndex, employee] of employees.entries()) {
      const shift = orderedShifts[employeeIndex % orderedShifts.length];
      for (const [dayIndex, workDate] of dates.entries()) {
        const dayOff = (dayIndex + employeeIndex) % 7 < 2;
        if (dayOff || leaveByEmployee.get(employee.id)?.has(workDate)) continue;
        await sequelize.query(`
          INSERT INTO hr_shift_assignments
            (id, employee_id, shift_id, work_date, branch_id, notes)
          VALUES
            (:id, :employeeId, :shiftId, CAST(:workDate AS date), :branchId, :notes)
          ON CONFLICT (employee_id, work_date) DO NOTHING
        `, {
          replacements: {
            id: randomUUID(), employeeId: employee.id, shiftId: shift.id, workDate, branchId: branch.id,
            notes: 'Roster kantor 24 jam; rotasi 5 hari kerja dan 2 hari libur.'
          },
          type: QueryTypes.INSERT,
          transaction
        });
      }
    }
  });
  const assignmentsAfter = await HRShiftAssignment.count({ where: { workDate: { [Op.between]: [dates[0], dates.at(-1)] } } });
  const inserted = assignmentsAfter - assignmentsBefore;
  console.info(`Roster ${startDate}–${dates.at(-1)}: ${employees.length} employees, ${inserted} new assignments; existing assignments and approved leave were preserved.`);
} finally {
  await sequelize.close();
}
