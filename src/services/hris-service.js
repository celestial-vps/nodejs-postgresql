import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { config } from '../config/env.js';

import * as extensionModels from '../config/hris-extension-models.js';
import { AppError } from '../utils/errors.js';
import { calculatePayrollLine } from './hris-payroll-calculator.js';
import { HrisRepository } from '../repositories/hris-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { HrisDataRepository } from '../repositories/hris-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new HrisDataRepository();

const plain = (value) => value?.get ? value.get({ plain: true }) : value;
const pageOptions = ({ page = 1, limit = 20 }) => ({ limit, offset: (page - 1) * limit });
const jakartaDate = (date = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(date);
const monthRange = (month) => {
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    startDate: `${year}-${String(monthNumber).padStart(2, '0')}-01`,
    endDate: new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
  };
};
const timeMinutes = (value) => {
  const [hours, minutes] = String(value).split(':').map(Number);
  return hours * 60 + minutes;
};
const previousDate = (date) => {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() - 1);
  return result.toISOString().slice(0, 10);
};
const dateRange = ({ from, to }) => dataRepository.dateRangeCondition(from, to);
const payoutEncryptionKey = () => {
  const encoded = process.env.HR_BANK_ACCOUNT_ENCRYPTION_KEY;
  if (!encoded) throw new AppError(503, 'HR_PAYOUT_ENCRYPTION_UNAVAILABLE', 'HR_BANK_ACCOUNT_ENCRYPTION_KEY belum dikonfigurasi');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new AppError(500, 'HR_PAYOUT_ENCRYPTION_INVALID', 'HR_BANK_ACCOUNT_ENCRYPTION_KEY harus berupa base64 dari 32 byte');
  return key;
};
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function createHrisService({
  db,
  idGenerator = randomUUID,
  models: modelOverrides = {}
} = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new HrisRepository(db);
  const {
    User,
    UserNotification,
    HREmployee,
    HRShiftTemplate,
    HRShiftAssignment,
    HRAttendanceRecord,
    HRLeavePolicy,
    HRLeaveRequest,
    HROvertimeRequest,
    HRPayrollRule,
    HRPayrollRun,
    HRPayrollLine,
    HRKpiReview,
    AuditLog,
    HRJobOpening,
    HRCandidate,
    HRLifecycleTask,
    HREmployeeDocument,
    HRTrainingProgram,
    HRTrainingEnrollment,
    HROrgUnit,
    HRPosition,
    HREmployeeAssignment,
    HRExpenseClaim,
    HRKpiTemplate,
    HRDevelopmentPlan,
    HREmployeePayrollComponent,
    HREmployeePayoutAccount,
    StoreBranch
  } = { ...HrisDataRepository.defaultModels, ...extensionModels, ...modelOverrides };

  async function validateAttendanceLocation(employee, coordinates, transaction) {
    if (!employee.branchCode) return;
    const branch = await dataRepository.validateAttendanceLocationStoreBranchFindOne(StoreBranch, employee, transaction);
    if (!branch || branch.geofenceLatitude === null || branch.geofenceLatitude === undefined) return;
    if (!coordinates || !Number.isFinite(Number(coordinates.latitude)) || !Number.isFinite(Number(coordinates.longitude))) {
      throw new AppError(400, 'HR_GEOFENCE_LOCATION_REQUIRED', 'Izinkan akses lokasi untuk mencatat absensi di cabang ini');
    }
    const radians = (value) => value * Math.PI / 180;
    const lat1 = radians(Number(branch.geofenceLatitude)); const lat2 = radians(Number(coordinates.latitude));
    const deltaLat = lat2 - lat1; const deltaLon = radians(Number(coordinates.longitude) - Number(branch.geofenceLongitude));
    const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
    const distanceMeters = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (distanceMeters > Number(branch.geofenceRadiusMeters)) {
      throw new AppError(403, 'HR_GEOFENCE_OUTSIDE_RADIUS', `Lokasi berada di luar radius absensi (${Math.round(distanceMeters)} m dari cabang)`);
    }
  }

  async function getEmployeeForUser(userId, transaction) {
    const employee = await dataRepository.getEmployeeForUserHREmployeeFindOne(HREmployee, userId, transaction);
    if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Akun ini belum terhubung ke profil karyawan aktif');
    return employee;
  }

  async function getEffectivePayrollRules(payrollMonth, transaction) {
    const rules = await dataRepository.getEffectivePayrollRulesHRPayrollRuleFindOne(HRPayrollRule, payrollMonth, transaction);
    if (!rules) throw new AppError(409, 'HR_PAYROLL_RULES_MISSING', 'Aturan payroll belum dikonfigurasi untuk bulan ini');
    return plain(rules);
  }

  return {
    async listEmployees({ page = 1, limit = 20, search = '', status = 'all' } = {}) {
      const where = dataRepository.listEmployeesCondition(status, search);
      const result = await dataRepository.listEmployeesHREmployeeFindAndCountAll(HREmployee, where, User, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createEmployee(input) {
      if (input.userId && await dataRepository.createEmployeeHREmployeeFindOne(HREmployee, input)) {
        throw new AppError(409, 'HR_USER_ALREADY_LINKED', 'Akun pengguna sudah terhubung ke karyawan lain');
      }
      if (input.userId && !await dataRepository.createEmployeeUserFindByPk(User, input)) {
        throw new AppError(404, 'HR_USER_NOT_FOUND', 'Akun pengguna tidak ditemukan');
      }
      return dataRepository.createEmployeeHREmployeeCreate(HREmployee, idGenerator, input);
    },

    async updateEmployee(id, input) {
      return transactionManager.run(async (transaction) => {
        const employee = await dataRepository.updateEmployeeHREmployeeFindByPk(HREmployee, id, transaction);
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        if ((Object.hasOwn(input, 'monthlyBaseSalary') && Number(input.monthlyBaseSalary) !== Number(employee.monthlyBaseSalary))
          || (Object.hasOwn(input, 'monthlyFixedAllowance') && Number(input.monthlyFixedAllowance) !== Number(employee.monthlyFixedAllowance))) {
          throw new AppError(409, 'HR_COMPENSATION_APPROVAL_REQUIRED', 'Perubahan gaji dan tunjangan harus diajukan melalui alur persetujuan kompensasi');
        }
        if (input.userId && input.userId !== employee.userId) {
          const linked = await dataRepository.updateEmployeeHREmployeeFindOne(HREmployee, input, transaction);
          if (linked) throw new AppError(409, 'HR_USER_ALREADY_LINKED', 'Akun pengguna sudah terhubung ke karyawan lain');
          if (!await dataRepository.updateEmployeeUserFindByPk(User, input, transaction)) {
            throw new AppError(404, 'HR_USER_NOT_FOUND', 'Akun pengguna tidak ditemukan');
          }
        }
        const updates = { ...input };
        if (updates.status === 'terminated' && !updates.terminationDate) updates.terminationDate = jakartaDate();
        await records.update(employee, updates, { transaction });
        return plain(employee);
      });
    },

    async listShifts() {
      return dataRepository.listShiftsHRShiftTemplateFindAll(HRShiftTemplate);
    },

    async createShift(input) {
      return dataRepository.createShiftHRShiftTemplateCreate(HRShiftTemplate, idGenerator, input);
    },

    async assignShift(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const [employee, shift] = await Promise.all([
          dataRepository.assignShiftHREmployeeFindByPk2(HREmployee, input, transaction),
          dataRepository.assignShiftHRShiftTemplateFindByPk(HRShiftTemplate, input, transaction)
        ]);
        if (!employee || employee.status !== 'active') {
          throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
        }
        if (!shift || !shift.active) throw new AppError(404, 'HR_SHIFT_NOT_FOUND', 'Shift aktif tidak ditemukan');
        const [assignment, created] = await dataRepository.assignShiftHRShiftAssignmentFindOrCreate(HRShiftAssignment, employee, input, idGenerator, actorId, transaction);
        if (!created) await records.update(assignment, { shiftId: shift.id, notes: input.notes ?? null, assignedBy: actorId }, { transaction });
        return plain(assignment);
      });
    },

    async listAttendance({ page = 1, limit = 20, from, to, status } = {}) {
      const result = await dataRepository.listAttendanceHRAttendanceRecordFindAndCountAll(HRAttendanceRecord, dateRange, from, to, status, HREmployee, HRShiftAssignment, HRShiftTemplate, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listMyAttendance(userId, { page = 1, limit = 20, from, to } = {}) {
      const employee = await getEmployeeForUser(userId);
      const result = await dataRepository.listMyAttendanceHRAttendanceRecordFindAndCountAll(HRAttendanceRecord, employee, dateRange, from, to, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async checkIn(userId, coordinates, now = new Date()) {
      if (coordinates instanceof Date) { now = coordinates; coordinates = null; }
      const workDate = jakartaDate(now);
      return transactionManager.run(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        await validateAttendanceLocation(employee, coordinates, transaction);
        const assignment = await dataRepository.checkInHRShiftAssignmentFindOne(HRShiftAssignment, employee, workDate, HRShiftTemplate, transaction);
        const existing = await dataRepository.checkInHRAttendanceRecordFindOne(HRAttendanceRecord, employee, workDate, transaction);
        if (existing?.checkInAt) throw new AppError(409, 'HR_ALREADY_CHECKED_IN', 'Absensi masuk hari ini sudah tercatat');
        const localTime = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).format(now);
        const lateThreshold = assignment?.shift
          ? timeMinutes(assignment.shift.startTime) + Number(assignment.shift.graceMinutes)
          : null;
        const status = lateThreshold !== null && timeMinutes(localTime) > lateThreshold ? 'late' : 'present';
        const values = {
          checkInAt: now,
          status,
          shiftAssignmentId: assignment?.id ?? null,
          source: 'self_service'
        };
        if (existing) {
          await records.update(existing, values, { transaction });
          return plain(existing);
        }
        return plain(await dataRepository.checkInHRAttendanceRecordCreate(HRAttendanceRecord, idGenerator, employee, workDate, values, transaction));
      });
    },

    async checkOut(userId, coordinates, now = new Date()) {
      if (coordinates instanceof Date) { now = coordinates; coordinates = null; }
      const workDate = jakartaDate(now);
      return transactionManager.run(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        await validateAttendanceLocation(employee, coordinates, transaction);
        const attendance = await dataRepository.checkOutHRAttendanceRecordFindOne2(HRAttendanceRecord, employee, previousDate, workDate, transaction);
        if (!attendance?.checkInAt) throw new AppError(409, 'HR_CHECK_IN_REQUIRED', 'Catat absensi masuk sebelum absensi pulang');
        if (attendance.checkOutAt) throw new AppError(409, 'HR_ALREADY_CHECKED_OUT', 'Absensi pulang hari ini sudah tercatat');
        if (now < new Date(attendance.checkInAt)) throw new AppError(400, 'HR_INVALID_CHECK_OUT', 'Waktu pulang tidak boleh sebelum waktu masuk');
        await records.update(attendance, { checkOutAt: now }, { transaction });
        return plain(attendance);
      });
    },

    async adjustAttendance(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const employee = await dataRepository.adjustAttendanceHREmployeeFindByPk3(HREmployee, input, transaction);
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        if (input.checkInAt && input.checkOutAt && new Date(input.checkOutAt) < new Date(input.checkInAt)) {
          throw new AppError(400, 'HR_INVALID_ATTENDANCE_RANGE', 'Waktu pulang tidak boleh sebelum waktu masuk');
        }
        const [record, created] = await dataRepository.adjustAttendanceHRAttendanceRecordFindOrCreate(HRAttendanceRecord, employee, input, idGenerator, actorId, transaction);
        if (!created) await records.update(record, { ...input, source: 'admin', approvedBy: actorId }, { transaction });
        return plain(record);
      });
    },

    async listLeavePolicies(activeOnly = false) {
      return dataRepository.listLeavePoliciesHRLeavePolicyFindAll(HRLeavePolicy, activeOnly);
    },

    async createLeavePolicy(input) {
      return dataRepository.createLeavePolicyHRLeavePolicyCreate(HRLeavePolicy, idGenerator, input);
    },

    async listLeaveRequests({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await dataRepository.listLeaveRequestsHRLeaveRequestFindAndCountAll(HRLeaveRequest, employee, status, HREmployee, HRLeavePolicy, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createLeaveRequest(input, userId) {
      return transactionManager.run(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        const policy = await dataRepository.createLeaveRequestHRLeavePolicyFindByPk(HRLeavePolicy, input, transaction);
        if (!policy?.active) throw new AppError(404, 'HR_LEAVE_POLICY_NOT_FOUND', 'Kebijakan cuti aktif tidak ditemukan');
        const overlap = await dataRepository.createLeaveRequestHRLeaveRequestFindOne(HRLeaveRequest, employee, input, transaction);
        if (overlap) throw new AppError(409, 'HR_LEAVE_OVERLAP', 'Tanggal cuti bertumpang tindih dengan permintaan lain');
        if (policy.annualQuotaDays > 0) {
          const yearStart = `${input.startDate.slice(0, 4)}-01-01`;
          const yearEnd = `${input.startDate.slice(0, 4)}-12-31`;
          const used = await dataRepository.createLeaveRequestHRLeaveRequestSum(HRLeaveRequest, employee, policy, yearStart, yearEnd, transaction) ?? 0;
          const quotaDays = Math.min(Number(policy.annualQuotaDays), Number(employee.annualLeaveDays));
          if (Number(used) + Number(input.requestedDays) > quotaDays) {
            throw new AppError(409, 'HR_LEAVE_QUOTA_EXCEEDED', 'Permintaan melebihi sisa kuota cuti tahunan');
          }
        }
        return plain(await dataRepository.createLeaveRequestHRLeaveRequestCreate(HRLeaveRequest, idGenerator, employee, input, transaction));
      });
    },

    async decideLeaveRequest(id, actorId, decision, decisionNote = null) {
      return transactionManager.run(async (transaction) => {
        const request = await dataRepository.decideLeaveRequestHRLeaveRequestFindByPk(HRLeaveRequest, id, HREmployee, transaction);
        if (!request) throw new AppError(404, 'HR_LEAVE_REQUEST_NOT_FOUND', 'Permintaan cuti tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_LEAVE_INVALID_STATE', 'Permintaan cuti sudah diproses');
        if (request.employee?.userId === actorId) {
          throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui permintaan cutinya sendiri');
        }
        await records.update(request, {
          status: decision,
          decidedBy: actorId,
          decisionNote: decisionNote?.trim() || null,
          decidedAt: new Date()
        }, { transaction });
        return plain(request);
      });
    },

    async createOvertimeRequest(input, userId) {
      const employee = await getEmployeeForUser(userId);
      return dataRepository.createOvertimeRequestHROvertimeRequestCreate(HROvertimeRequest, idGenerator, employee, input);
    },

    async listOvertimeRequests({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await dataRepository.listOvertimeRequestsHROvertimeRequestFindAndCountAll(HROvertimeRequest, employee, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async decideOvertimeRequest(id, actorId, decision, decisionNote = null) {
      return transactionManager.run(async (transaction) => {
        const request = await dataRepository.decideOvertimeRequestHROvertimeRequestFindByPk(HROvertimeRequest, id, HREmployee, transaction);
        if (!request) throw new AppError(404, 'HR_OVERTIME_NOT_FOUND', 'Permintaan lembur tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_OVERTIME_INVALID_STATE', 'Permintaan lembur sudah diproses');
        if (request.employee?.userId === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui lemburnya sendiri');
        await records.update(request, {
          status: decision, decidedBy: actorId, decisionNote: decisionNote?.trim() || null, decidedAt: new Date()
        }, { transaction });
        return plain(request);
      });
    },

    async listPayrollRules() {
      return dataRepository.listPayrollRulesHRPayrollRuleFindAll(HRPayrollRule);
    },

    async createPayrollRules(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const existing = await dataRepository.createPayrollRulesHRPayrollRuleFindAll(HRPayrollRule, transaction);
        const newFrom = input.effectiveFrom;
        const newTo = input.effectiveTo ?? null;
        const overlapping = existing.filter((rule) => {
          const oldTo = rule.effectiveTo ?? '9999-12-31';
          const nextTo = newTo ?? '9999-12-31';
          return newFrom <= oldTo && rule.effectiveFrom <= nextTo;
        });
        for (const rule of overlapping) {
          if (!rule.effectiveTo && rule.effectiveFrom < newFrom) {
            await records.update(rule, { effectiveTo: previousDate(newFrom) }, { transaction });
          } else {
            throw new AppError(409, 'HR_PAYROLL_RULES_OVERLAP', 'Periode aturan payroll tidak boleh bertumpang tindih');
          }
        }
        const brackets = input.pph21Brackets;
        if (brackets[brackets.length - 1].upTo !== null ||
            brackets.slice(0, -1).some((bracket) => bracket.upTo == null) ||
            brackets.some((bracket, index) => index > 0 &&
              (brackets[index - 1].upTo == null || bracket.upTo <= brackets[index - 1].upTo))) {
          throw new AppError(400, 'HR_INVALID_TAX_BRACKETS', 'Lapisan tarif PPh 21 harus berurutan dan lapisan terakhir tidak berbatas');
        }
        return plain(await dataRepository.createPayrollRulesHRPayrollRuleCreate(HRPayrollRule, idGenerator, input, actorId, transaction));
      });
    },

    async listPayrollRuns({ page = 1, limit = 20 } = {}) {
      const result = await dataRepository.listPayrollRunsHRPayrollRunFindAndCountAll(HRPayrollRun, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async getPayrollRun(id) {
      const run = await dataRepository.getPayrollRunHRPayrollRunFindByPk(HRPayrollRun, id, HRPayrollLine, HREmployee);
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
      return plain(run);
    },

    async createPayrollRun({ payrollMonth }, actorId) {
      const { startDate, endDate } = monthRange(payrollMonth);
      if (endDate >= jakartaDate()) {
        throw new AppError(400, 'HR_PAYROLL_PERIOD_OPEN', 'Payroll hanya dapat dihitung setelah periode bulanan berakhir');
      }
      return transactionManager.run(async (transaction) => {
        if (await dataRepository.createPayrollRunHRPayrollRunFindOne(HRPayrollRun, payrollMonth, transaction)) {
          throw new AppError(409, 'HR_PAYROLL_RUN_EXISTS', 'Payroll untuk bulan ini sudah dibuat');
        }
        await sqlRepository.createPayrollRunUpdateEmployees({ startDate }, transaction);
        await sqlRepository.createPayrollRunUpdateCompensationChangeRequests({ startDate }, transaction);
        const rules = await getEffectivePayrollRules(payrollMonth, transaction);
        const employees = await dataRepository.createPayrollRunHREmployeeFindAll(HREmployee, transaction);
        const employeeIds = employees.map((employee) => employee.id);
        const [assignments, attendances, leaveRequests, overtimeRequests, payrollComponents] = employeeIds.length
          ? await Promise.all(dataRepository.createPayrollRunCondition(HRShiftAssignment, employeeIds, startDate, endDate, transaction, HRAttendanceRecord, HRLeaveRequest, HRLeavePolicy, HROvertimeRequest, HREmployeePayrollComponent, payrollMonth))
          : [[], [], [], [], []];
        const activeLoans = employeeIds.length ? await sqlRepository.createPayrollRunEmployeeLoans({ employeeIds, payrollMonth }, transaction) : [];
        const assignmentByEmployee = new Map(employeeIds.map((id) => [id, []]));
        for (const assignment of assignments) assignmentByEmployee.get(assignment.employeeId).push(assignment);
        const attendanceByEmployeeDate = new Map(attendances.map((record) =>
          [`${record.employeeId}:${record.attendanceDate}`, record]
        ));
        const leaveByEmployee = new Map(employeeIds.map((id) => [id, []]));
        for (const request of leaveRequests) {
          if (request.policy?.paid) leaveByEmployee.get(request.employeeId).push(request);
        }
        const overtimeByEmployee = new Map(employeeIds.map((id) => [id, []]));
        for (const request of overtimeRequests) overtimeByEmployee.get(request.employeeId).push(request);
        const componentsByEmployee = new Map(employeeIds.map((id) => [id, []]));
        for (const component of payrollComponents) {
          componentsByEmployee.get(component.employeeId).push(plain(component));
        }
        const loansByEmployee = new Map(employeeIds.map((id) => [id, []]));
        for (const loan of activeLoans) loansByEmployee.get(loan.employee_id).push(loan);
        const [year] = payrollMonth.split('-');
        const yearStart = `${year}-01-01`;
        const previousMonthEnd = new Date(`${startDate}T00:00:00Z`);
        previousMonthEnd.setUTCDate(previousMonthEnd.getUTCDate() - 1);
        const previousRuns = payrollMonth.slice(5, 7) === '01'
          ? []
          : await dataRepository.createPayrollRunHRPayrollRunFindAll(HRPayrollRun, yearStart, previousMonthEnd, HRPayrollLine, employeeIds, transaction);
        const ytdByEmployee = new Map(employeeIds.map((id) => [id, { taxable: 0, pph21: 0 }]));
        for (const run of previousRuns) {
          for (const line of run.lines ?? []) {
            const totals = ytdByEmployee.get(line.employeeId);
            totals.taxable += Number(line.details?.taxableMonthlyIncome ?? 0);
            totals.pph21 += Number(line.pph21);
          }
        }
        const lines = employees.map((employee) => {
          const scheduled = (assignmentByEmployee.get(employee.id) ?? [])
            .filter((assignment) => assignment.workDate <= endDate);
          const employeeLeaves = leaveByEmployee.get(employee.id) ?? [];
          let absentDays = 0;
          for (const assignment of scheduled) {
            const record = attendanceByEmployeeDate.get(`${employee.id}:${assignment.workDate}`);
            if (record && ['present', 'late'].includes(record.status)) continue;
            const paidLeave = employeeLeaves.some((leave) =>
              leave.startDate <= assignment.workDate && leave.endDate >= assignment.workDate
            );
            if (!paidLeave) absentDays += 1;
          }
          const approvedOvertime = overtimeByEmployee.get(employee.id) ?? [];
          const overtimeHours = approvedOvertime.reduce((sum, item) => sum + Number(item.hours), 0);
          const overtimeUnits = approvedOvertime.reduce((sum, item) =>
            sum + Number(item.hours) * Number(item.multiplier), 0);
          const overtimeMultiplier = overtimeHours ? overtimeUnits / overtimeHours : 1.5;
          const ytd = ytdByEmployee.get(employee.id);
          const loanInstallments = (loansByEmployee.get(employee.id) ?? []).map((loan) => ({
            loanId: loan.id, amount: Math.min(Number(loan.balance), Number(loan.installment_amount))
          }));
          const loanComponents = loanInstallments.map((loan, index) => ({
            id: loan.loanId, name: `Cicilan pinjaman ${index + 1}`, componentType: 'deduction', amount: loan.amount,
            taxable: false, includedInBpjsBase: false, active: true
          }));
          const calculated = calculatePayrollLine({
            employee: plain(employee),
            overtimeHours,
            overtimeMultiplier,
            absentDays,
            scheduledDays: scheduled.length,
            payrollMonth,
            yearToDateTaxableIncome: ytd.taxable,
            yearToDatePph21: ytd.pph21,
            components: [...(componentsByEmployee.get(employee.id) ?? []), ...loanComponents],
            rules
          });
          const { taxableMonthlyIncome, payrollComponents: componentSnapshot, ...line } = calculated;
          return {
            id: idGenerator(),
            employeeId: employee.id,
            ...line,
            details: {
              attendanceScheduledDays: scheduled.length,
              unpaidAbsenceDays: absentDays,
              approvedOvertimeHours: overtimeHours,
              loanInstallments,
              payrollComponents: componentSnapshot,
              taxableMonthlyIncome,
              pph21Calculation: 'annualized_progressive_with_december_reconciliation'
            }
          };
        });
        const grossTotal = lines.reduce((sum, line) => sum + line.grossPay, 0);
        const deductionTotal = lines.reduce((sum, line) =>
          sum + line.unpaidAbsenceDeduction + line.pph21 + line.bpjsHealthEmployee +
          line.bpjsJhtEmployee + line.bpjsJpEmployee + line.otherDeduction, 0);
        const run = await dataRepository.createPayrollRunHRPayrollRunCreate(HRPayrollRun, idGenerator, payrollMonth, rules, lines, grossTotal, deductionTotal, actorId, transaction);
        if (lines.length) {
          await dataRepository.createPayrollRunHRPayrollLineBulkCreate(HRPayrollLine, lines, run, transaction);
        }
        return plain(await dataRepository.createPayrollRunHRPayrollRunFindByPk(HRPayrollRun, run, HRPayrollLine, HREmployee, transaction));
      });
    },

    async approvePayrollRun(id, actorId) {
      return transactionManager.run(async (transaction) => {
        const run = await dataRepository.approvePayrollRunHRPayrollRunFindByPk2(HRPayrollRun, id, transaction);
        if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
        if (run.status !== 'draft') throw new AppError(409, 'HR_PAYROLL_INVALID_STATE', 'Payroll run bukan draft');
        if (run.preparedBy === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pembuat payroll tidak dapat menyetujui payroll sendiri');
        const lines = await dataRepository.approvePayrollRunHRPayrollLineFindAll(HRPayrollLine, run, transaction);
        for (const line of lines) {
          for (const installment of line.details?.loanInstallments ?? []) {
            const loan = await sqlRepository.statementEmployeeLoans({ id: installment.loanId }, transaction);
            if (!loan) continue;
            const amount = Math.min(Number(installment.amount), Number(loan.balance));
            const balance = Math.max(0, Number(loan.balance) - amount);
            await sqlRepository.statementInsertEmployeeLoanPayments({ id: idGenerator(), loanId: loan.id, runId: run.id, amount }, transaction);
            await sqlRepository.statementUpdateEmployeeLoans({ id: loan.id, balance }, transaction);
          }
        }
        await records.update(run, { status: 'approved', approvedBy: actorId, approvedAt: new Date() }, { transaction });
        return plain(await dataRepository.approvePayrollRunHRPayrollRunFindByPk3(HRPayrollRun, run, HRPayrollLine, transaction));
      });
    },

    async listMyPayslips(userId, { page = 1, limit = 12 } = {}) {
      const employee = await getEmployeeForUser(userId);
      const result = await dataRepository.listMyPayslipsHRPayrollLineFindAndCountAll(HRPayrollLine, employee, HRPayrollRun, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listKpiReviews({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await dataRepository.listKpiReviewsHRKpiReviewFindAndCountAll(HRKpiReview, employee, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createKpiReview(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const employee = await dataRepository.createKpiReviewHREmployeeFindByPk4(HREmployee, input, transaction);
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        const weightedScore = input.metrics.reduce((sum, metric) => {
          const score = metric.target === 0
            ? (metric.actual > 0 ? 100 : 0)
            : Math.min(100, metric.actual / metric.target * 100);
          return sum + score * metric.weight / 100;
        }, 0);
        return plain(await dataRepository.createKpiReviewHRKpiReviewCreate(HRKpiReview, idGenerator, input, weightedScore, actorId, transaction));
      });
    },

    async approveKpiReview(id, actorId) {
      return transactionManager.run(async (transaction) => {
        const review = await dataRepository.approveKpiReviewHRKpiReviewFindByPk(HRKpiReview, id, HREmployee, transaction);
        if (!review) throw new AppError(404, 'HR_KPI_REVIEW_NOT_FOUND', 'Review KPI tidak ditemukan');
        if (review.status !== 'submitted') throw new AppError(409, 'HR_KPI_INVALID_STATE', 'Review KPI tidak menunggu persetujuan');
        if (review.createdBy === actorId || review.employee?.userId === actorId) {
          throw new AppError(403, 'HR_SELF_APPROVAL', 'Pembuat atau karyawan yang dinilai tidak dapat menyetujui review KPI');
        }
        await records.update(review, { status: 'approved', approvedBy: actorId, approvedAt: new Date() }, { transaction });
        return plain(review);
      });
    },

    async listJobOpenings({ page = 1, limit = 20, search = '', status = 'all' } = {}) {
      const result = await dataRepository.listJobOpeningsHRJobOpeningFindAndCountAll(HRJobOpening, status, search, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createJobOpening(input, actorId) {
      return plain(await dataRepository.createJobOpeningHRJobOpeningCreate(HRJobOpening, idGenerator, input, actorId));
    },

    async listCandidates({ page = 1, limit = 20, search = '', stage = 'all', openingId } = {}) {
      const result = await dataRepository.listCandidatesHRCandidateFindAndCountAll(HRCandidate, stage, openingId, search, HRJobOpening, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createCandidate(input) {
      if (input.openingId) {
        const opening = await dataRepository.createCandidateHRJobOpeningFindByPk(HRJobOpening, input);
        if (!opening || opening.status !== 'open') {
          throw new AppError(404, 'HR_JOB_OPENING_NOT_FOUND', 'Lowongan aktif tidak ditemukan');
        }
      }
      return plain(await dataRepository.createCandidateHRCandidateCreate(HRCandidate, idGenerator, input));
    },

    async updateCandidate(id, input) {
      const candidate = await dataRepository.updateCandidateHRCandidateFindByPk(HRCandidate, id);
      if (!candidate) throw new AppError(404, 'HR_CANDIDATE_NOT_FOUND', 'Kandidat tidak ditemukan');
      await records.update(candidate, { ...input, ...(input.stage === 'hired' && !candidate.hiredAt ? { hiredAt: new Date() } : {}) });
      return plain(candidate);
    },

    async listLifecycleTasks({ page = 1, limit = 20, lifecycleType = 'all', status = 'all' } = {}) {
      const result = await dataRepository.listLifecycleTasksHRLifecycleTaskFindAndCountAll(HRLifecycleTask, lifecycleType, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createLifecycleTask(input, actorId) {
      const [employee, assignee] = await Promise.all([
        dataRepository.createLifecycleTaskHREmployeeFindByPk(HREmployee, input),
        input.assignedTo ? dataRepository.createLifecycleTaskUserFindByPk(User, input) : null
      ]);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      if (input.assignedTo && !assignee) throw new AppError(404, 'HR_ASSIGNEE_NOT_FOUND', 'Akun penanggung jawab tidak ditemukan');
      return plain(await dataRepository.createLifecycleTaskHRLifecycleTaskCreate(HRLifecycleTask, idGenerator, input, actorId));
    },

    async updateLifecycleTask(id, input) {
      const task = await dataRepository.updateLifecycleTaskHRLifecycleTaskFindByPk(HRLifecycleTask, id);
      if (!task) throw new AppError(404, 'HR_LIFECYCLE_TASK_NOT_FOUND', 'Tugas onboarding/offboarding tidak ditemukan');
      await records.update(task, {
        ...input,
        completedAt: input.status === 'completed' ? new Date() : null
      });
      return plain(task);
    },

    async listEmployeeDocuments({ page = 1, limit = 20, employeeId, status = 'active' } = {}) {
      const result = await dataRepository.listEmployeeDocumentsHREmployeeDocumentFindAndCountAll(HREmployeeDocument, employeeId, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createEmployeeDocument(input, actorId) {
      const employee = await dataRepository.createEmployeeDocumentHREmployeeFindByPk(HREmployee, input);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      return plain(await dataRepository.createEmployeeDocumentHREmployeeDocumentCreate(HREmployeeDocument, idGenerator, input, actorId));
    },

    async getEmployeeDocumentFile(id) {
      const document = await dataRepository.getEmployeeDocumentFileHREmployeeDocumentFindByPk(HREmployeeDocument, id);
      if (!document || document.status !== 'active') {
        throw new AppError(404, 'HR_DOCUMENT_NOT_FOUND', 'Dokumen aktif tidak ditemukan');
      }
      return plain(document);
    },

    async archiveEmployeeDocument(id) {
      const document = await dataRepository.archiveEmployeeDocumentHREmployeeDocumentFindByPk(HREmployeeDocument, id);
      if (!document) throw new AppError(404, 'HR_DOCUMENT_NOT_FOUND', 'Dokumen karyawan tidak ditemukan');
      await records.update(document, { status: 'archived' });
      return plain(document);
    },

    async listTrainingPrograms({ page = 1, limit = 20, active } = {}) {
      const result = await dataRepository.listTrainingProgramsHRTrainingProgramFindAndCountAll(HRTrainingProgram, active, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createTrainingProgram(input, actorId) {
      return plain(await dataRepository.createTrainingProgramHRTrainingProgramCreate(HRTrainingProgram, idGenerator, input, actorId));
    },

    async listTrainingEnrollments({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await dataRepository.listTrainingEnrollmentsHRTrainingEnrollmentFindAndCountAll(HRTrainingEnrollment, status, HRTrainingProgram, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createTrainingEnrollment(input, actorId) {
      const [employee, program] = await Promise.all([
        dataRepository.createTrainingEnrollmentHREmployeeFindByPk(HREmployee, input),
        dataRepository.createTrainingEnrollmentHRTrainingProgramFindByPk(HRTrainingProgram, input)
      ]);
      if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
      if (!program || !program.active) throw new AppError(404, 'HR_TRAINING_PROGRAM_NOT_FOUND', 'Program pelatihan aktif tidak ditemukan');
      const existing = await dataRepository.createTrainingEnrollmentHRTrainingEnrollmentFindOne(HRTrainingEnrollment, employee, program);
      if (existing) throw new AppError(409, 'HR_TRAINING_ENROLLMENT_EXISTS', 'Karyawan sudah terdaftar pada program ini');
      return plain(await dataRepository.createTrainingEnrollmentHRTrainingEnrollmentCreate(HRTrainingEnrollment, idGenerator, input, actorId));
    },

    async updateTrainingEnrollment(id, input) {
      const enrollment = await dataRepository.updateTrainingEnrollmentHRTrainingEnrollmentFindByPk(HRTrainingEnrollment, id);
      if (!enrollment) throw new AppError(404, 'HR_TRAINING_ENROLLMENT_NOT_FOUND', 'Pendaftaran pelatihan tidak ditemukan');
      await records.update(enrollment, {
        ...input,
        completionDate: input.status === 'completed'
          ? input.completionDate ?? jakartaDate()
          : input.completionDate
      });
      return plain(enrollment);
    },

    async getReports() {
      const [employeeStatuses, attendanceStatuses, leaveStatuses, approvedPayroll, candidateStages, trainingStatuses] =
        await Promise.all(dataRepository.getReportsCondition(HREmployee, HRAttendanceRecord, HRLeaveRequest, HRPayrollRun, HRCandidate, HRTrainingEnrollment));
      const grouped = (rows) => Object.fromEntries(rows.map((row) => [row.status ?? row.stage, Number(row.count)]));
      return {
        employees: grouped(employeeStatuses),
        attendanceLast30Days: grouped(attendanceStatuses),
        leaveRequests: grouped(leaveStatuses),
        candidates: grouped(candidateStages),
        trainingEnrollments: grouped(trainingStatuses),
        approvedPayroll: approvedPayroll.map((run) => ({
          ...run,
          employeeCount: Number(run.employeeCount),
          grossTotal: Number(run.grossTotal),
          deductionTotal: Number(run.deductionTotal),
          netTotal: Number(run.netTotal)
        }))
      };
    },

    async listApprovals(actorId) {
      const actorEmployee = await dataRepository.listApprovalsHREmployeeFindOne(HREmployee, actorId);
      const [leave, overtime, payroll, kpi] = await Promise.all(dataRepository.listApprovalsCondition(HRLeaveRequest, actorEmployee, HREmployee, HROvertimeRequest, HRPayrollRun, actorId, HRKpiReview));
      return [
        ...leave.map((item) => ({ id: item.id, type: 'leave', title: 'Permohonan cuti', subject: item.employee?.fullName, summary: `${item.startDate} – ${item.endDate}`, createdAt: item.createdAt })),
        ...overtime.map((item) => ({ id: item.id, type: 'overtime', title: 'Permohonan lembur', subject: item.employee?.fullName, summary: `${item.workDate} · ${item.hours} jam`, createdAt: item.createdAt })),
        ...payroll.map((item) => ({ id: item.id, type: 'payroll', title: 'Finalisasi payroll', subject: item.payrollMonth, summary: `${item.employeeCount} karyawan · netto ${item.netTotal}`, createdAt: item.createdAt })),
        ...kpi.map((item) => ({ id: item.id, type: 'kpi', title: 'Review KPI', subject: item.employee?.fullName, summary: `${item.periodStart} – ${item.periodEnd} · skor ${item.score}`, createdAt: item.createdAt }))
      ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    },

    async listOrgStructure() {
      const today = jakartaDate();
      const [units, positions, assignments] = await Promise.all(dataRepository.listOrgStructureCondition(HROrgUnit, HREmployee, HRPosition, HREmployeeAssignment, today));
      return {
        orgUnits: units.map(plain),
        positions: positions.map(plain),
        assignments: assignments.map(plain)
      };
    },

    async createOrgUnit(input) {
      if (input.parentId) {
        const parent = await dataRepository.createOrgUnitHROrgUnitFindByPk(HROrgUnit, input);
        if (!parent || !parent.active) throw new AppError(404, 'HR_ORG_PARENT_NOT_FOUND', 'Unit organisasi induk aktif tidak ditemukan');
      }
      if (input.managerEmployeeId) {
        const manager = await dataRepository.createOrgUnitHREmployeeFindByPk(HREmployee, input);
        if (!manager || manager.status !== 'active') throw new AppError(404, 'HR_MANAGER_NOT_FOUND', 'Manajer aktif tidak ditemukan');
      }
      return plain(await dataRepository.createOrgUnitHROrgUnitCreate(HROrgUnit, idGenerator, input));
    },

    async createPosition(input) {
      return plain(await dataRepository.createPositionHRPositionCreate(HRPosition, idGenerator, input));
    },

    async assignEmployeePosition(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const [employee, orgUnit, position, manager, matrixManager] = await Promise.all([
          dataRepository.assignEmployeePositionHREmployeeFindByPk5(HREmployee, input, transaction),
          dataRepository.assignEmployeePositionHROrgUnitFindByPk(HROrgUnit, input, transaction),
          dataRepository.assignEmployeePositionHRPositionFindByPk(HRPosition, input, transaction),
          input.managerEmployeeId
            ? dataRepository.assignEmployeePositionHREmployeeFindByPk6(HREmployee, input, transaction)
            : null,
          input.matrixManagerEmployeeId
            ? dataRepository.assignEmployeePositionHREmployeeFindByPk7(HREmployee, input, transaction)
            : null
        ]);
        if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
        if (!orgUnit?.active) throw new AppError(404, 'HR_ORG_UNIT_NOT_FOUND', 'Unit organisasi aktif tidak ditemukan');
        if (!position?.active) throw new AppError(404, 'HR_POSITION_NOT_FOUND', 'Jabatan aktif tidak ditemukan');
        if (input.managerEmployeeId && (!manager || manager.status !== 'active')) {
          throw new AppError(404, 'HR_MANAGER_NOT_FOUND', 'Manajer aktif tidak ditemukan');
        }
        if (input.matrixManagerEmployeeId && (!matrixManager || matrixManager.status !== 'active')) {
          throw new AppError(404, 'HR_MATRIX_MANAGER_NOT_FOUND', 'Atasan matriks aktif tidak ditemukan');
        }
        if (input.managerEmployeeId === employee.id) throw new AppError(400, 'HR_INVALID_MANAGER', 'Karyawan tidak dapat menjadi manajer dirinya sendiri');
        if (input.matrixManagerEmployeeId === employee.id) throw new AppError(400, 'HR_INVALID_MATRIX_MANAGER', 'Karyawan tidak dapat menjadi atasan matriks dirinya sendiri');
        const overlapping = await dataRepository.assignEmployeePositionHREmployeeAssignmentFindAll(HREmployeeAssignment, employee, input, transaction);
        const previousAssignment=overlapping.sort((a,b)=>String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)))[0];
        for (const assignment of overlapping) {
          if (input.effectiveFrom <= assignment.effectiveFrom) {
            throw new AppError(409, 'HR_ASSIGNMENT_OVERLAP', 'Tanggal penempatan baru bertumpang tindih dengan penempatan yang sudah ada');
          }
        }
        for (const assignment of overlapping) {
          await records.update(assignment, { effectiveTo: previousDate(input.effectiveFrom) }, { transaction });
        }
        const nextAssignment=plain(await dataRepository.assignEmployeePositionHREmployeeAssignmentCreate(HREmployeeAssignment, idGenerator, input, actorId, transaction));
        await sqlRepository.statementInsertEmployeeHistory({
          id:idGenerator(),employeeId:employee.id,effectiveDate:input.effectiveFrom,oldValue:JSON.stringify(previousAssignment?{
            orgUnitId:previousAssignment.orgUnitId,positionId:previousAssignment.positionId,managerEmployeeId:previousAssignment.managerEmployeeId,
            matrixManagerEmployeeId:previousAssignment.matrixManagerEmployeeId}:{}),newValue:JSON.stringify({orgUnitId:input.orgUnitId,positionId:input.positionId,
            managerEmployeeId:input.managerEmployeeId||null,matrixManagerEmployeeId:input.matrixManagerEmployeeId||null}),reason:'Perubahan penempatan organisasi',actorId}, transaction);
        return nextAssignment;
      });
    },

    async getLeaveBalances({ year = new Date().getFullYear() } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;
      const [employees, policies, requests] = await Promise.all(dataRepository.getLeaveBalancesCondition(employee, HREmployee, HRLeavePolicy, HRLeaveRequest, yearStart, yearEnd));
      const usedByEmployeePolicy = new Map();
      for (const request of requests) {
        const key = `${request.employeeId}:${request.policyId}`;
        usedByEmployeePolicy.set(key, (usedByEmployeePolicy.get(key) ?? 0) + Number(request.requestedDays));
      }
      return employees.map((item) => ({
        employee: {
          id: item.id,
          employeeCode: item.employeeCode,
          fullName: item.fullName,
          department: item.department
        },
        policies: policies.map((policy) => {
          const used = usedByEmployeePolicy.get(`${item.id}:${policy.id}`) ?? 0;
          const policyQuota = Number(policy.annualQuotaDays);
          const quota = policy.code === 'ANNUAL'
            ? Number(item.annualLeaveDays)
            : policyQuota > 0 ? policyQuota : null;
          return {
            policyId: policy.id,
            policyName: policy.name,
            quota,
            used,
            remaining: quota === null ? null : Math.max(0, quota - used)
          };
        })
      }));
    },

    async getLeaveCalendar({ from, to }) {
      const requests = await dataRepository.getLeaveCalendarHRLeaveRequestFindAll(HRLeaveRequest, to, from, HREmployee, HRLeavePolicy);
      return requests.map(plain);
    },

    async listExpenseClaims({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await dataRepository.listExpenseClaimsHRExpenseClaimFindAndCountAll(HRExpenseClaim, employee, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createExpenseClaim(input, userId) {
      const employee = await getEmployeeForUser(userId);
      const fingerprint = createHash('sha256').update([employee.id,input.category.toLowerCase(),Number(input.amount).toFixed(2),input.expenseDate].join('|')).digest('hex');
      return transactionManager.run(async (transaction) => {
        const duplicate = await sqlRepository.createExpenseClaimExpenseClaims({ employeeId: employee.id, fingerprint }, transaction);
        if (duplicate) throw new AppError(409, 'HR_EXPENSE_DUPLICATE', 'Klaim dengan kategori, tanggal, dan nominal yang sama sudah tercatat');
        const policy = await sqlRepository.createExpenseClaimExpensePolicies({ category: input.category, expenseDate: input.expenseDate, department: employee.department, jobTitle: employee.jobTitle }, transaction);
        if (policy) {
          if (Number(input.amount) > Number(policy.max_amount)) throw new AppError(400, 'HR_EXPENSE_POLICY_LIMIT', 'Nominal klaim melebihi batas kebijakan');
          if (policy.requires_receipt && !input.receiptStorageKey) throw new AppError(400, 'HR_EXPENSE_RECEIPT_REQUIRED', 'Bukti transaksi wajib disertakan sesuai kebijakan');
          if (policy.monthly_limit) {
            const monthStart = `${input.expenseDate.slice(0,7)}-01`;
            const spent = await sqlRepository.statementExpenseClaims({ employeeId: employee.id, category: input.category, monthStart }, transaction);
            if (Number(spent.amount) + Number(input.amount) > Number(policy.monthly_limit)) throw new AppError(400, 'HR_EXPENSE_MONTHLY_LIMIT', 'Klaim melampaui batas bulanan kategori ini');
          }
        }
        const claim = await dataRepository.createExpenseClaimHRExpenseClaimCreate(HRExpenseClaim, idGenerator, employee, input, fingerprint, transaction);
        return plain(claim);
      });
    },

    async decideExpenseClaim(id, actorId, decision, decisionNote = null, paymentReference = null) {
      return transactionManager.run(async (transaction) => {
        const claim = await dataRepository.decideExpenseClaimHRExpenseClaimFindByPk(HRExpenseClaim, id, HREmployee, transaction);
        if (!claim) throw new AppError(404, 'HR_EXPENSE_CLAIM_NOT_FOUND', 'Klaim reimbursement tidak ditemukan');
        if (claim.employee?.userId === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui klaimnya sendiri');
        if (decision === 'paid') {
          if (claim.status !== 'approved') throw new AppError(409, 'HR_EXPENSE_INVALID_STATE', 'Hanya klaim yang disetujui dapat ditandai dibayar');
          await records.update(claim, { status: 'paid', paidAt: new Date(), paymentReference: paymentReference?.trim() || null }, { transaction });
        } else {
          if (claim.status !== 'pending') throw new AppError(409, 'HR_EXPENSE_INVALID_STATE', 'Klaim sudah diproses');
          if (decision === 'approved') {
            const tiers = await sqlRepository.statementExpenseApprovalTiers({ amount: claim.amount }, transaction);
            if (tiers.length) {
              const priorSteps = await sqlRepository.statementExpenseApprovalSteps({ claimId: claim.id }, transaction);
              const approvedSteps = new Set(priorSteps.map((step) => Number(step.step)));
              const tier = tiers.find((item) => !approvedSteps.has(Number(item.step)));
              if (!tier) throw new AppError(409, 'HR_EXPENSE_APPROVAL_COMPLETE', 'Semua tingkat persetujuan klaim sudah selesai');
              const actor = await dataRepository.decideExpenseClaimUserFindByPk2(User, actorId, transaction);
              if (actor?.role !== tier.approver_role) throw new AppError(403, 'HR_EXPENSE_APPROVER_ROLE_REQUIRED', `Persetujuan berikutnya memerlukan role ${tier.approver_role}`);
              await sqlRepository.statementInsertExpenseApprovalSteps({ id: idGenerator(), claimId: claim.id, step: tier.step, actorId, note: decisionNote?.trim() || null }, transaction);
              const nextTier = tiers.find((item) => Number(item.step) > Number(tier.step));
              if (!nextTier) await records.update(claim, { status: 'approved', decidedBy: actorId, decisionNote: decisionNote?.trim() || null, decidedAt: new Date() }, { transaction });
              return plain(claim);
            }
          }
          await records.update(claim, {
            status: decision,
            decidedBy: actorId,
            decisionNote: decisionNote?.trim() || null,
            decidedAt: new Date()
          }, { transaction });
        }
        return plain(claim);
      });
    },

    async listKpiTemplates() {
      return dataRepository.listKpiTemplatesHRKpiTemplateFindAll(HRKpiTemplate);
    },

    async createKpiTemplate(input, actorId) {
      const totalWeight = input.metrics.reduce((sum, metric) => sum + Number(metric.weight), 0);
      if (Math.abs(totalWeight - 100) > 0.001) {
        throw new AppError(400, 'HR_INVALID_KPI_TEMPLATE', 'Bobot KPI template harus berjumlah 100');
      }
      return plain(await dataRepository.createKpiTemplateHRKpiTemplateCreate(HRKpiTemplate, idGenerator, input, actorId));
    },

    async listDevelopmentPlans({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await dataRepository.listDevelopmentPlansHRDevelopmentPlanFindAndCountAll(HRDevelopmentPlan, employee, status, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createDevelopmentPlan(input, actorId) {
      const employee = await dataRepository.createDevelopmentPlanHREmployeeFindByPk(HREmployee, input);
      if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
      return plain(await dataRepository.createDevelopmentPlanHRDevelopmentPlanCreate(HRDevelopmentPlan, idGenerator, input, actorId));
    },

    async updateDevelopmentPlan(id, input, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const plan = await dataRepository.updateDevelopmentPlanHRDevelopmentPlanFindByPk(HRDevelopmentPlan, id);
      if (!plan || (employee && plan.employeeId !== employee.id)) {
        throw new AppError(404, 'HR_DEVELOPMENT_PLAN_NOT_FOUND', 'Rencana pengembangan tidak ditemukan');
      }
      await records.update(plan, input);
      return plain(plan);
    },

    async listPayrollComponents({ page = 1, limit = 20, employeeId } = {}) {
      const result = await dataRepository.listPayrollComponentsHREmployeePayrollComponentFindAndCountAll(HREmployeePayrollComponent, employeeId, HREmployee, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createPayrollComponent(input, actorId) {
      const employee = await dataRepository.createPayrollComponentHREmployeeFindByPk(HREmployee, input);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      return plain(await dataRepository.createPayrollComponentHREmployeePayrollComponentCreate(HREmployeePayrollComponent, idGenerator, input, actorId));
    },

    async archivePayrollComponent(id) {
      const component = await dataRepository.archivePayrollComponentHREmployeePayrollComponentFindByPk(HREmployeePayrollComponent, id);
      if (!component) throw new AppError(404, 'HR_PAYROLL_COMPONENT_NOT_FOUND', 'Komponen payroll tidak ditemukan');
      await records.update(component, { active: false });
      return plain(component);
    },

    async savePayoutAccount(employeeId, input, actorId) {
      return transactionManager.run(async (transaction) => {
      const employee = await dataRepository.savePayoutAccountHREmployeeFindByPk(HREmployee, employeeId, transaction);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      const currentAccount = await dataRepository.savePayoutAccountHREmployeePayoutAccountFindByPk(HREmployeePayoutAccount, employeeId, transaction);
      if (currentAccount) throw new AppError(409, 'HR_PAYOUT_CHANGE_APPROVAL_REQUIRED', 'Perubahan rekening yang sudah terdaftar harus diajukan melalui alur persetujuan rekening');
      const fingerprint = createHmac('sha256', payoutEncryptionKey()).update(input.accountNumber.trim()).digest('hex');
      const duplicates = await sqlRepository.savePayoutAccountEmployeePayoutAccounts({ fingerprint, employeeId }, transaction);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', payoutEncryptionKey(), iv);
      const encrypted = Buffer.concat([
        cipher.update(input.accountNumber, 'utf8'),
        cipher.final()
      ]);
      const values = {
        bankName: input.bankName,
        accountHolder: input.accountHolder,
        encryptedAccountNumber: encrypted.toString('base64'),
        encryptionIv: iv.toString('hex'),
        encryptionTag: cipher.getAuthTag().toString('hex'),
        accountFingerprint: fingerprint,
        updatedBy: actorId
      };
      await dataRepository.savePayoutAccountHREmployeePayoutAccountFindOrCreate(HREmployeePayoutAccount, employeeId, values, transaction);
      await sqlRepository.savePayoutAccountInsertPayoutAccountHistory({ id: idGenerator(), employeeId, bankName: input.bankName, accountHolder: input.accountHolder,
          maskedNumber: `****${input.accountNumber.slice(-4)}`, fingerprint, actorId, reason: input.changeReason ?? null }, transaction);
      return {
        employeeId,
        bankName: input.bankName,
        accountHolder: input.accountHolder,
        accountNumberMasked: `••••${input.accountNumber.slice(-4)}`,
        duplicateAccountWarning: duplicates.length > 0,
        duplicateEmployees: duplicates.map((duplicate) => ({ employeeCode: duplicate.employee_code, fullName: duplicate.full_name }))
      };
    });
    },

    async requestPayoutAccountChange(employeeId, input, actorId) {
      const employee = await dataRepository.requestPayoutAccountChangeHREmployeeFindByPk(HREmployee, employeeId);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      const pending = await sqlRepository.requestPayoutAccountChangePayoutAccountChangeRequests({ employeeId });
      if (pending) throw new AppError(409, 'HR_PAYOUT_CHANGE_PENDING', 'Perubahan rekening karyawan masih menunggu persetujuan');
      const key = payoutEncryptionKey();
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(input.accountNumber, 'utf8'), cipher.final()]);
      const fingerprint = createHmac('sha256', key).update(input.accountNumber.trim()).digest('hex');
      return sqlRepository.requestPayoutAccountChangeInsertPayoutAccountChangeRequests({ id: idGenerator(), employeeId, bankName: input.bankName, accountHolder: input.accountHolder,
          encrypted: encrypted.toString('base64'), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), fingerprint, reason: input.reason, actorId });
    },

    async requestMyPayoutAccountChange(userId, input) {
      const employee = await getEmployeeForUser(userId);
      return this.requestPayoutAccountChange(employee.id, input, userId);
    },

    async listPayoutAccountChanges(status = 'all') {
      return sqlRepository.listPayoutAccountChanges({ status });
    },

    async decidePayoutAccountChange(id, actorId, decision, decisionNote = null) {
      return transactionManager.run(async (transaction) => {
        const request = await sqlRepository.decidePayoutAccountChange({ id }, transaction);
        if (!request) throw new AppError(404, 'HR_PAYOUT_CHANGE_NOT_FOUND', 'Permintaan rekening tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_PAYOUT_CHANGE_PROCESSED', 'Permintaan rekening sudah diproses');
        if (request.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui perubahan rekening sendiri');
        if (decision === 'rejected') {
          await sqlRepository.statementUpdatePayoutAccountChangeRequests({ id, actorId, note: decisionNote ?? null }, transaction);
          return { id, status: 'rejected' };
        }
        const duplicate = await sqlRepository.statementEmployeePayoutAccounts({ fingerprint: request.account_fingerprint, employeeId: request.employee_id }, transaction);
        const payout = await dataRepository.decidePayoutAccountChangeHREmployeePayoutAccountFindByPk(HREmployeePayoutAccount, request, transaction);
        const values = { bankName: request.bank_name, accountHolder: request.account_holder, encryptedAccountNumber: request.encrypted_account_number,
          encryptionIv: request.encryption_iv, encryptionTag: request.encryption_tag, accountFingerprint: request.account_fingerprint, updatedBy: actorId };
        if (payout) await records.update(payout, values, { transaction });
        else await dataRepository.decidePayoutAccountChangeHREmployeePayoutAccountCreate(HREmployeePayoutAccount, request, values, transaction);
        await sqlRepository.statementInsertPayoutAccountHistory({ historyId: idGenerator(), employeeId: request.employee_id, bankName: request.bank_name, accountHolder: request.account_holder,
            masked: '****', fingerprint: request.account_fingerprint, actorId, reason: request.reason }, transaction);
        await sqlRepository.statementUpdatePayoutAccountChangeRequests2({ id, actorId, note: decisionNote ?? null }, transaction);
        const employee = await dataRepository.decidePayoutAccountChangeHREmployeeFindByPk8(HREmployee, request, transaction);
        if (employee?.userId) await dataRepository.decidePayoutAccountChangeUserNotificationCreate(UserNotification, idGenerator, employee, id, transaction);
        return { id, status: 'approved', duplicateAccountWarning: duplicate.length > 0, duplicateEmployees: duplicate.map((row) => row.employee_code) };
      });
    },

    async exportPayrollBankCsv(id) {
      const run = await dataRepository.exportPayrollBankCsvHRPayrollRunFindByPk(HRPayrollRun, id, HRPayrollLine, HREmployee, HREmployeePayoutAccount);
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
      if (run.status !== 'approved') throw new AppError(409, 'HR_PAYROLL_INVALID_STATE', 'Ekspor bank hanya tersedia untuk payroll yang disetujui');
      const key = payoutEncryptionKey();
      const columns = config.hrBankExportColumns;
      const lines = [columns.join(',')];
      for (const line of run.lines ?? []) {
        const payout = line.employee?.payoutAccount;
        if (!payout) throw new AppError(409, 'HR_PAYOUT_ACCOUNT_MISSING', `Rekening pembayaran belum terdaftar untuk ${line.employee?.employeeCode ?? line.employeeId}`);
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(payout.encryptionIv, 'hex'));
        decipher.setAuthTag(Buffer.from(payout.encryptionTag, 'hex'));
        let accountNumber;
        try {
          accountNumber = Buffer.concat([
            decipher.update(Buffer.from(payout.encryptedAccountNumber, 'base64')),
            decipher.final()
          ]).toString('utf8');
        } catch {
          throw new AppError(500, 'HR_PAYOUT_DECRYPTION_FAILED', 'Data rekening tidak dapat dibuka; periksa kunci enkripsi');
        }
        const values = {
          employee_id: line.employee.id,
          employee_code: line.employee.employeeCode,
          employee_name: line.employee.fullName,
          bank_name: payout.bankName,
          account_holder: payout.accountHolder,
          account_number: accountNumber,
          amount: line.netPay,
          reference: `PAYROLL-${run.payrollMonth}`,
          branch_code: line.employee.branchCode ?? ''
        };
        lines.push(columns.map((column) => csvCell(values[column])).join(','));
      }
      return lines.join('\r\n');
    },

    async getPayrollTaxReport(year) {
      const runs = await dataRepository.getPayrollTaxReportHRPayrollRunFindAll(HRPayrollRun, year, HRPayrollLine);
      return runs.map((run) => {
        return (run.lines ?? []).reduce((summary, line) => ({
          payrollMonth: run.payrollMonth,
          employeeCount: Number(run.employeeCount),
          pph21: summary.pph21 + Number(line.pph21),
          bpjsEmployee: summary.bpjsEmployee + Number(line.bpjsHealthEmployee) +
            Number(line.bpjsJhtEmployee) + Number(line.bpjsJpEmployee),
          bpjsEmployer: summary.bpjsEmployer + Number(line.bpjsEmployerTotal)
        }), { payrollMonth: run.payrollMonth, employeeCount: Number(run.employeeCount), pph21: 0, bpjsEmployee: 0, bpjsEmployer: 0 });
      });
    },

    async listHrisAuditLogs({ page = 1, limit = 20 } = {}) {
      const result = await dataRepository.listHrisAuditLogsAuditLogFindAndCountAll(AuditLog, pageOptions, page, limit);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    }
  };
}

export const hrisService = createHrisService();
