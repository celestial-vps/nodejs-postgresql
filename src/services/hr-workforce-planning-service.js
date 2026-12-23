import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { HrWorkforcePlanningRepository } from '../repositories/hr-workforce-planning-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createHrWorkforcePlanningService(db) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new HrWorkforcePlanningRepository(db);
  async function employeeForUser(userId, transaction, { required = true } = {}) {
    const [employee] = await sqlRepository.employeeForUser({ userId }, transaction);
    if (!employee && required) throw new AppError(404, 'HR_EMPLOYEE_PROFILE_NOT_FOUND', 'Profil karyawan aktif tidak ditemukan');
    return employee;
  }

  async function listSchedule({ from, to, branchId }) {
    return sqlRepository.listSchedule({ from, to, branchId: branchId || null });
  }

  async function setRequirement(input, userId) {
    const [row] = await sqlRepository.setRequirement({ id: randomUUID(), ...input, userId });
    return row;
  }

  async function listRequirements(branchId) {
    return sqlRepository.listRequirements({ branchId: branchId || null });
  }

  async function coverageReport({ from, to, branchId }) {
    return sqlRepository.coverageReport({ from, to, branchId: branchId || null });
  }

  async function createShiftAssignment(input, userId) {
    const [employee] = await sqlRepository.createShiftAssignmentEmployees({ employeeId: input.employeeId });
    if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
    const [row] = await sqlRepository.createShiftAssignmentInsertShiftAssignments({ id: randomUUID(), ...input, notes: input.notes ?? null, userId });
    return row;
  }

  async function generateRecurringRoster(input, userId) { return transactionManager.run(async (transaction) => {
    const branch = await sqlRepository.generateRecurringRosterStoreBranches({ branchId: input.branchId }, transaction).then((rows) => rows[0]);
    if (!branch) throw new AppError(404, 'HR_BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    const employees = await sqlRepository.generateRecurringRosterEmployees(undefined, transaction);
    const shifts = await sqlRepository.generateRecurringRosterShiftTemplates(undefined, transaction);
    if (!employees.length) throw new AppError(409, 'HR_NO_ACTIVE_EMPLOYEES', 'Tidak ada karyawan aktif untuk dijadwalkan');
    if (shifts.length !== 3) throw new AppError(409, 'HR_24H_SHIFTS_NOT_CONFIGURED', 'Tiga template shift kantor 24 jam belum tersedia');

    const dayCount = Number(input.weeks) * 7;
    const startDate = new Date(`${input.startDate}T00:00:00.000Z`);
    const dates = Array.from({ length: dayCount }, (_, index) => {
      const date = new Date(startDate);
      date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    });
    const leaveRows = await sqlRepository.generateRecurringRosterLeaveRequests({ startDate: dates[0], endDate: dates.at(-1) }, transaction);
    const leaveByEmployee = new Map();
    for (const leave of leaveRows) {
      const employeeLeaves = leaveByEmployee.get(leave.employeeId) ?? new Set();
      dates.filter((date) => date >= leave.startDate && date <= leave.endDate).forEach((date) => employeeLeaves.add(date));
      leaveByEmployee.set(leave.employeeId, employeeLeaves);
    }
    const values = [];
    for (const [employeeIndex, employee] of employees.entries()) {
      const shift = shifts[employeeIndex % shifts.length];
      for (const [dayIndex, workDate] of dates.entries()) {
        if ((dayIndex % 7 + employeeIndex) % 7 < 2 || leaveByEmployee.get(employee.id)?.has(workDate)) continue;
        values.push({
          id: randomUUID(), employeeId: employee.id, shiftId: shift.id, branchId: input.branchId,
          workDate, userId, notes: 'Roster berulang kantor 24 jam; 5 hari kerja dan 2 hari libur.'
        });
      }
    }
    if (!values.length) throw new AppError(409, 'HR_EMPTY_RECURRING_ROSTER', 'Tidak ada jadwal yang dapat dibuat pada rentang ini');
    const created = await sqlRepository.statementInsertShiftAssignments(values, transaction);
    const requirementValues = [];
    for (const shift of shifts) {
      for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
        requirementValues.push({
          id: randomUUID(), branchId: input.branchId, shiftId: shift.id, dayOfWeek, requiredCount: input.minimumStaffPerShift ?? 1, userId
        });
      }
    }
    const requirements = await sqlRepository.statementInsertShiftStaffingRequirements(requirementValues, transaction);
    const preserved = values.length - created.length;
    return { branchId: input.branchId, startDate: dates[0], endDate: dates.at(-1), weeks: Number(input.weeks), scheduledCount: created.length, preservedExistingCount: preserved, activeEmployeeCount: employees.length, minimumStaffPerShift: input.minimumStaffPerShift ?? 1, staffingRequirementsCreated: requirements.length };
  }); }

  async function listMySchedule(userId, { from, to }) {
    const employee = await employeeForUser(userId, undefined, { required: false });
    if (!employee) return [];
    return sqlRepository.listMySchedule({ employeeId: employee.id, from, to });
  }

  async function listSwapOptions(userId, { from, to }) {
    const employee = await employeeForUser(userId, undefined, { required: false });
    if (!employee) return [];
    return sqlRepository.listSwapOptions({ employeeId: employee.id, from, to });
  }

  async function createSwapRequest(userId, input) {
    return transactionManager.run(async (transaction) => {
      const employee = await employeeForUser(userId, transaction);
      const assignments = await sqlRepository.createSwapRequestShiftAssignments({ ids: [input.requesterAssignmentId, input.targetAssignmentId] }, transaction);
      if (assignments.length !== 2) throw new AppError(404, 'HR_SHIFT_ASSIGNMENT_NOT_FOUND', 'Jadwal shift tidak ditemukan');
      const own = assignments.find((assignment) => assignment.id === input.requesterAssignmentId);
      const target = assignments.find((assignment) => assignment.id === input.targetAssignmentId);
      if (own.employee_id !== employee.id) throw new AppError(403, 'HR_SHIFT_SWAP_NOT_OWNED', 'Permintaan harus berasal dari jadwal Anda');
      if (own.employee_id === target.employee_id || own.branch_id !== target.branch_id || own.work_date !== target.work_date || own.work_date < new Date().toISOString().slice(0, 10)) {
        throw new AppError(400, 'HR_SHIFT_SWAP_INVALID', 'Jadwal yang ditukar harus milik karyawan berbeda pada cabang dan tanggal yang sama');
      }
      const checkIns = await sqlRepository.createSwapRequestAttendanceRecords({ ids: [own.id, target.id] }, transaction);
      if (checkIns.length) throw new AppError(409, 'HR_SHIFT_SWAP_ALREADY_STARTED', 'Jadwal yang sudah dimulai tidak dapat ditukar');
      const [row] = await sqlRepository.createSwapRequestInsertShiftSwapRequests({ id: randomUUID(), employeeId: employee.id, ...input }, transaction);
      return row;
    });
  }

  async function listSwapRequests(userId = null, isAdmin = false) {
    return sqlRepository.listSwapRequests({ userId, isAdmin });
  }

  async function decideSwapRequest(id, managerId, managerRole, { decision, decisionNote }) {
    return transactionManager.run(async (transaction) => {
      const [request] = await sqlRepository.decideSwapRequestShiftSwapRequests({ id }, transaction);
      if (!request || request.status !== 'pending') throw new AppError(409, 'HR_SHIFT_SWAP_NOT_PENDING', 'Permintaan tukar shift tidak ditemukan atau sudah diputuskan');
      const [requester] = await sqlRepository.decideSwapRequestEmployees({ employeeId: request.requester_employee_id }, transaction);
      const [targetEmployee] = await sqlRepository.decideSwapRequestShiftAssignments({ assignmentId: request.target_assignment_id }, transaction);
      if (requester?.user_id === managerId || targetEmployee?.user_id === managerId) {
        throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan yang terlibat tidak dapat menyetujui permintaannya sendiri');
      }
      if (managerRole !== 'admin') {
        const [manager] = await sqlRepository.statementEmployees({ managerId }, transaction);
        const [authorized] = manager ? await sqlRepository.statementEmployeeAssignments({ managerEmployeeId: manager.id, requesterAssignmentId: request.requester_assignment_id, employeeId: request.requester_employee_id }, transaction) : [];
        if (!authorized) throw new AppError(403, 'HR_SHIFT_SWAP_MANAGER_REQUIRED', 'Persetujuan hanya dapat diberikan oleh atasan langsung atau admin HR');
      }
      if (decision === 'approved') {
        const assignments = await sqlRepository.statementShiftAssignments({ ids: [request.requester_assignment_id, request.target_assignment_id] }, transaction);
        const requesterAssignment = assignments.find((assignment) => assignment.id === request.requester_assignment_id);
        const targetAssignment = assignments.find((assignment) => assignment.id === request.target_assignment_id);
        if (assignments.length !== 2 || !requesterAssignment || !targetAssignment ||
            requesterAssignment.employee_id !== request.requester_employee_id ||
            requesterAssignment.branch_id !== targetAssignment.branch_id ||
            requesterAssignment.work_date !== targetAssignment.work_date ||
            requesterAssignment.work_date < new Date().toISOString().slice(0, 10)) {
          throw new AppError(409, 'HR_SHIFT_SWAP_STALE', 'Jadwal berubah; permintaan tukar shift tidak dapat diterapkan');
        }
        const checkIns = await sqlRepository.statementAttendanceRecords({ ids: [request.requester_assignment_id, request.target_assignment_id] }, transaction);
        if (checkIns.length) throw new AppError(409, 'HR_SHIFT_SWAP_ALREADY_STARTED', 'Jadwal yang sudah dimulai tidak dapat ditukar');
        const firstAssignment = assignments.find((assignment) => assignment.id === request.requester_assignment_id);
        const secondAssignment = assignments.find((assignment) => assignment.id === request.target_assignment_id);
        await sqlRepository.statementUpdateShiftAssignments({ firstId: request.requester_assignment_id, secondId: request.target_assignment_id,
            firstShift: firstAssignment.shift_id, secondShift: secondAssignment.shift_id,
            ids: [request.requester_assignment_id, request.target_assignment_id] }, transaction);
      }
      const [updated] = await sqlRepository.statementUpdateShiftSwapRequests({ id, status: decision, managerId, decisionNote: decisionNote ?? null }, transaction);
      return updated;
    });
  }

  async function setOvertimeBudget(input, userId) {
    const [row] = await sqlRepository.setOvertimeBudget({ id: randomUUID(), ...input, userId });
    return row;
  }

  async function overtimeBudgetReport({ month, branchId }) {
    return sqlRepository.overtimeBudgetReport({ month, branchId: branchId || null });
  }

  return { listSchedule, setRequirement, listRequirements, coverageReport, createShiftAssignment, generateRecurringRoster,
    listMySchedule, listSwapOptions,
    createSwapRequest, listSwapRequests, decideSwapRequest, setOvertimeBudget, overtimeBudgetReport };
}

export const hrWorkforcePlanningService = createHrWorkforcePlanningService();
