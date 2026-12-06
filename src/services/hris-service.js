import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import * as defaultModels from '../config/models.js';
import * as extensionModels from '../config/hris-extension-models.js';
import { AppError } from '../utils/errors.js';
import { calculatePayrollLine } from './hris-payroll-calculator.js';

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
const dateRange = ({ from, to }) => from || to
  ? { attendanceDate: { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) } }
  : {};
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
  db = sequelize,
  idGenerator = randomUUID,
  models: modelOverrides = {}
} = {}) {
  const {
    User,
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
    HREmployeePayoutAccount
  } = { ...defaultModels, ...extensionModels, ...modelOverrides };

  async function getEmployeeForUser(userId, transaction) {
    const employee = await HREmployee.findOne({
      where: { userId, status: 'active' },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Akun ini belum terhubung ke profil karyawan aktif');
    return employee;
  }

  async function getEffectivePayrollRules(payrollMonth, transaction) {
    const rules = await HRPayrollRule.findOne({
      where: {
        effectiveFrom: { [Op.lte]: payrollMonth },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: payrollMonth } }]
      },
      order: [['effectiveFrom', 'DESC']],
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (!rules) throw new AppError(409, 'HR_PAYROLL_RULES_MISSING', 'Aturan payroll belum dikonfigurasi untuk bulan ini');
    return plain(rules);
  }

  return {
    async listEmployees({ page = 1, limit = 20, search = '', status = 'all' } = {}) {
      const where = {
        ...(status === 'all' ? {} : { status }),
        ...(search ? {
          [Op.or]: [
            { employeeCode: { [Op.iLike]: `%${search}%` } },
            { fullName: { [Op.iLike]: `%${search}%` } },
            { department: { [Op.iLike]: `%${search}%` } }
          ]
        } : {})
      };
      const result = await HREmployee.findAndCountAll({
        where,
        include: [{ model: User, as: 'account', attributes: ['id', 'email', 'role'], required: false }],
        order: [['fullName', 'ASC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createEmployee(input) {
      if (input.userId && await HREmployee.findOne({ where: { userId: input.userId } })) {
        throw new AppError(409, 'HR_USER_ALREADY_LINKED', 'Akun pengguna sudah terhubung ke karyawan lain');
      }
      if (input.userId && !await User.findByPk(input.userId)) {
        throw new AppError(404, 'HR_USER_NOT_FOUND', 'Akun pengguna tidak ditemukan');
      }
      return HREmployee.create({ id: idGenerator(), ...input });
    },

    async updateEmployee(id, input) {
      return db.transaction(async (transaction) => {
        const employee = await HREmployee.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        if (input.userId && input.userId !== employee.userId) {
          const linked = await HREmployee.findOne({ where: { userId: input.userId }, transaction });
          if (linked) throw new AppError(409, 'HR_USER_ALREADY_LINKED', 'Akun pengguna sudah terhubung ke karyawan lain');
          if (!await User.findByPk(input.userId, { transaction })) {
            throw new AppError(404, 'HR_USER_NOT_FOUND', 'Akun pengguna tidak ditemukan');
          }
        }
        await employee.update(input, { transaction });
        return plain(employee);
      });
    },

    async listShifts() {
      return HRShiftTemplate.findAll({ order: [['startTime', 'ASC'], ['name', 'ASC']] });
    },

    async createShift(input) {
      return HRShiftTemplate.create({ id: idGenerator(), ...input });
    },

    async assignShift(input, actorId) {
      return db.transaction(async (transaction) => {
        const [employee, shift] = await Promise.all([
          HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE }),
          HRShiftTemplate.findByPk(input.shiftId, { transaction, lock: transaction.LOCK.UPDATE })
        ]);
        if (!employee || employee.status !== 'active') {
          throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
        }
        if (!shift || !shift.active) throw new AppError(404, 'HR_SHIFT_NOT_FOUND', 'Shift aktif tidak ditemukan');
        const [assignment, created] = await HRShiftAssignment.findOrCreate({
          where: { employeeId: employee.id, workDate: input.workDate },
          defaults: { id: idGenerator(), ...input, assignedBy: actorId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!created) await assignment.update({ shiftId: shift.id, notes: input.notes ?? null, assignedBy: actorId }, { transaction });
        return plain(assignment);
      });
    },

    async listAttendance({ page = 1, limit = 20, from, to, status } = {}) {
      const result = await HRAttendanceRecord.findAndCountAll({
        where: {
          ...dateRange({ from, to }),
          ...(status && status !== 'all' ? { status } : {})
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          {
            model: HRShiftAssignment,
            as: 'shiftAssignment',
            include: [{ model: HRShiftTemplate, as: 'shift', attributes: ['name', 'startTime', 'endTime'] }],
            required: false
          }
        ],
        order: [['attendanceDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listMyAttendance(userId, { page = 1, limit = 20, from, to } = {}) {
      const employee = await getEmployeeForUser(userId);
      const result = await HRAttendanceRecord.findAndCountAll({
        where: {
          employeeId: employee.id,
          ...dateRange({ from, to })
        },
        order: [['attendanceDate', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async checkIn(userId, now = new Date()) {
      const workDate = jakartaDate(now);
      return db.transaction(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        const assignment = await HRShiftAssignment.findOne({
          where: { employeeId: employee.id, workDate },
          include: [{ model: HRShiftTemplate, as: 'shift' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const existing = await HRAttendanceRecord.findOne({
          where: { employeeId: employee.id, attendanceDate: workDate },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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
          await existing.update(values, { transaction });
          return plain(existing);
        }
        return plain(await HRAttendanceRecord.create({
          id: idGenerator(), employeeId: employee.id, attendanceDate: workDate, ...values
        }, { transaction }));
      });
    },

    async checkOut(userId, now = new Date()) {
      const workDate = jakartaDate(now);
      return db.transaction(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        const attendance = await HRAttendanceRecord.findOne({
          where: {
            employeeId: employee.id,
            attendanceDate: { [Op.in]: [previousDate(workDate), workDate] },
            checkInAt: { [Op.ne]: null },
            checkOutAt: null
          },
          order: [['attendanceDate', 'DESC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!attendance?.checkInAt) throw new AppError(409, 'HR_CHECK_IN_REQUIRED', 'Catat absensi masuk sebelum absensi pulang');
        if (attendance.checkOutAt) throw new AppError(409, 'HR_ALREADY_CHECKED_OUT', 'Absensi pulang hari ini sudah tercatat');
        if (now < new Date(attendance.checkInAt)) throw new AppError(400, 'HR_INVALID_CHECK_OUT', 'Waktu pulang tidak boleh sebelum waktu masuk');
        await attendance.update({ checkOutAt: now }, { transaction });
        return plain(attendance);
      });
    },

    async adjustAttendance(input, actorId) {
      return db.transaction(async (transaction) => {
        const employee = await HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        if (input.checkInAt && input.checkOutAt && new Date(input.checkOutAt) < new Date(input.checkInAt)) {
          throw new AppError(400, 'HR_INVALID_ATTENDANCE_RANGE', 'Waktu pulang tidak boleh sebelum waktu masuk');
        }
        const [record, created] = await HRAttendanceRecord.findOrCreate({
          where: { employeeId: employee.id, attendanceDate: input.attendanceDate },
          defaults: {
            id: idGenerator(), ...input, source: 'admin', approvedBy: actorId
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!created) await record.update({ ...input, source: 'admin', approvedBy: actorId }, { transaction });
        return plain(record);
      });
    },

    async listLeavePolicies(activeOnly = false) {
      return HRLeavePolicy.findAll({
        where: activeOnly ? { active: true } : {},
        order: [['name', 'ASC']]
      });
    },

    async createLeavePolicy(input) {
      return HRLeavePolicy.create({ id: idGenerator(), ...input });
    },

    async listLeaveRequests({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await HRLeaveRequest.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          { model: HRLeavePolicy, as: 'policy', attributes: ['id', 'code', 'name', 'paid', 'annualQuotaDays'] }
        ],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createLeaveRequest(input, userId) {
      return db.transaction(async (transaction) => {
        const employee = await getEmployeeForUser(userId, transaction);
        const policy = await HRLeavePolicy.findByPk(input.policyId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!policy?.active) throw new AppError(404, 'HR_LEAVE_POLICY_NOT_FOUND', 'Kebijakan cuti aktif tidak ditemukan');
        const overlap = await HRLeaveRequest.findOne({
          where: {
            employeeId: employee.id,
            status: { [Op.in]: ['pending', 'approved'] },
            startDate: { [Op.lte]: input.endDate },
            endDate: { [Op.gte]: input.startDate }
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (overlap) throw new AppError(409, 'HR_LEAVE_OVERLAP', 'Tanggal cuti bertumpang tindih dengan permintaan lain');
        if (policy.annualQuotaDays > 0) {
          const yearStart = `${input.startDate.slice(0, 4)}-01-01`;
          const yearEnd = `${input.startDate.slice(0, 4)}-12-31`;
          const used = await HRLeaveRequest.sum('requestedDays', {
            where: {
              employeeId: employee.id,
              policyId: policy.id,
              status: 'approved',
              startDate: { [Op.gte]: yearStart, [Op.lte]: yearEnd }
            },
            transaction
          }) ?? 0;
          const quotaDays = Math.min(Number(policy.annualQuotaDays), Number(employee.annualLeaveDays));
          if (Number(used) + Number(input.requestedDays) > quotaDays) {
            throw new AppError(409, 'HR_LEAVE_QUOTA_EXCEEDED', 'Permintaan melebihi sisa kuota cuti tahunan');
          }
        }
        return plain(await HRLeaveRequest.create({
          id: idGenerator(), employeeId: employee.id, ...input, status: 'pending'
        }, { transaction }));
      });
    },

    async decideLeaveRequest(id, actorId, decision, decisionNote = null) {
      return db.transaction(async (transaction) => {
        const request = await HRLeaveRequest.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!request) throw new AppError(404, 'HR_LEAVE_REQUEST_NOT_FOUND', 'Permintaan cuti tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_LEAVE_INVALID_STATE', 'Permintaan cuti sudah diproses');
        if (request.employee?.userId === actorId) {
          throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui permintaan cutinya sendiri');
        }
        await request.update({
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
      return HROvertimeRequest.create({
        id: idGenerator(), employeeId: employee.id, ...input, status: 'pending'
      });
    },

    async listOvertimeRequests({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await HROvertimeRequest.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['workDate', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async decideOvertimeRequest(id, actorId, decision, decisionNote = null) {
      return db.transaction(async (transaction) => {
        const request = await HROvertimeRequest.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!request) throw new AppError(404, 'HR_OVERTIME_NOT_FOUND', 'Permintaan lembur tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_OVERTIME_INVALID_STATE', 'Permintaan lembur sudah diproses');
        if (request.employee?.userId === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui lemburnya sendiri');
        await request.update({
          status: decision, decidedBy: actorId, decisionNote: decisionNote?.trim() || null, decidedAt: new Date()
        }, { transaction });
        return plain(request);
      });
    },

    async listPayrollRules() {
      return HRPayrollRule.findAll({ order: [['effectiveFrom', 'DESC']] });
    },

    async createPayrollRules(input, actorId) {
      return db.transaction(async (transaction) => {
        const existing = await HRPayrollRule.findAll({ transaction, lock: transaction.LOCK.UPDATE });
        const newFrom = input.effectiveFrom;
        const newTo = input.effectiveTo ?? null;
        const overlapping = existing.filter((rule) => {
          const oldTo = rule.effectiveTo ?? '9999-12-31';
          const nextTo = newTo ?? '9999-12-31';
          return newFrom <= oldTo && rule.effectiveFrom <= nextTo;
        });
        for (const rule of overlapping) {
          if (!rule.effectiveTo && rule.effectiveFrom < newFrom) {
            await rule.update({ effectiveTo: previousDate(newFrom) }, { transaction });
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
        return plain(await HRPayrollRule.create({
          id: idGenerator(), ...input, createdBy: actorId
        }, { transaction }));
      });
    },

    async listPayrollRuns({ page = 1, limit = 20 } = {}) {
      const result = await HRPayrollRun.findAndCountAll({
        order: [['payrollMonth', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async getPayrollRun(id) {
      const run = await HRPayrollRun.findByPk(id, {
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }]
        }]
      });
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
      return plain(run);
    },

    async createPayrollRun({ payrollMonth }, actorId) {
      const { startDate, endDate } = monthRange(payrollMonth);
      if (endDate >= jakartaDate()) {
        throw new AppError(400, 'HR_PAYROLL_PERIOD_OPEN', 'Payroll hanya dapat dihitung setelah periode bulanan berakhir');
      }
      return db.transaction(async (transaction) => {
        if (await HRPayrollRun.findOne({ where: { payrollMonth }, transaction, lock: transaction.LOCK.UPDATE })) {
          throw new AppError(409, 'HR_PAYROLL_RUN_EXISTS', 'Payroll untuk bulan ini sudah dibuat');
        }
        const rules = await getEffectivePayrollRules(payrollMonth, transaction);
        const employees = await HREmployee.findAll({
          where: { status: 'active' },
          order: [['employeeCode', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const employeeIds = employees.map((employee) => employee.id);
        const [assignments, attendances, leaveRequests, overtimeRequests, payrollComponents] = employeeIds.length
          ? await Promise.all([
              HRShiftAssignment.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, workDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HRAttendanceRecord.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, attendanceDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HRLeaveRequest.findAll({
                where: {
                  employeeId: { [Op.in]: employeeIds }, status: 'approved',
                  startDate: { [Op.lte]: endDate }, endDate: { [Op.gte]: startDate }
                },
                include: [{ model: HRLeavePolicy, as: 'policy', attributes: ['paid'] }],
                transaction
              }),
              HROvertimeRequest.findAll({
                where: { employeeId: { [Op.in]: employeeIds }, status: 'approved', workDate: { [Op.between]: [startDate, endDate] } },
                transaction
              }),
              HREmployeePayrollComponent.findAll({
                where: {
                  employeeId: { [Op.in]: employeeIds },
                  active: true,
                  effectiveFrom: { [Op.lte]: payrollMonth },
                  [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: payrollMonth } }]
                },
                transaction
              })
            ])
          : [[], [], [], [], []];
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
        const [year] = payrollMonth.split('-');
        const yearStart = `${year}-01-01`;
        const previousMonthEnd = new Date(`${startDate}T00:00:00Z`);
        previousMonthEnd.setUTCDate(previousMonthEnd.getUTCDate() - 1);
        const previousRuns = payrollMonth.slice(5, 7) === '01'
          ? []
          : await HRPayrollRun.findAll({
              where: {
                payrollMonth: { [Op.between]: [yearStart, previousMonthEnd.toISOString().slice(0, 10)] },
                status: 'approved'
              },
              include: [{
                model: HRPayrollLine,
                as: 'lines',
                where: { employeeId: { [Op.in]: employeeIds } },
                required: true,
                attributes: ['employeeId', 'pph21', 'details']
              }],
              transaction
            });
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
          const calculated = calculatePayrollLine({
            employee: plain(employee),
            overtimeHours,
            overtimeMultiplier,
            absentDays,
            scheduledDays: scheduled.length,
            payrollMonth,
            yearToDateTaxableIncome: ytd.taxable,
            yearToDatePph21: ytd.pph21,
            components: componentsByEmployee.get(employee.id) ?? [],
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
        const run = await HRPayrollRun.create({
          id: idGenerator(),
          payrollMonth,
          status: 'draft',
          rulesSnapshot: rules,
          employeeCount: lines.length,
          grossTotal,
          deductionTotal,
          netTotal: lines.reduce((sum, line) => sum + line.netPay, 0),
          preparedBy: actorId
        }, { transaction });
        if (lines.length) {
          await HRPayrollLine.bulkCreate(lines.map((line) => ({ ...line, payrollRunId: run.id })), { transaction });
        }
        return plain(await HRPayrollRun.findByPk(run.id, {
          include: [{
            model: HRPayrollLine,
            as: 'lines',
            include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName'] }]
          }],
          transaction
        }));
      });
    },

    async approvePayrollRun(id, actorId) {
      return db.transaction(async (transaction) => {
        const run = await HRPayrollRun.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
        if (run.status !== 'draft') throw new AppError(409, 'HR_PAYROLL_INVALID_STATE', 'Payroll run bukan draft');
        if (run.preparedBy === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pembuat payroll tidak dapat menyetujui payroll sendiri');
        await run.update({ status: 'approved', approvedBy: actorId, approvedAt: new Date() }, { transaction });
        return plain(await HRPayrollRun.findByPk(run.id, {
          include: [{ model: HRPayrollLine, as: 'lines' }],
          transaction
        }));
      });
    },

    async listMyPayslips(userId, { page = 1, limit = 12 } = {}) {
      const employee = await getEmployeeForUser(userId);
      const result = await HRPayrollLine.findAndCountAll({
        where: { employeeId: employee.id },
        include: [{
          model: HRPayrollRun,
          as: 'run',
          where: { status: 'approved' },
          attributes: ['id', 'payrollMonth', 'approvedAt']
        }],
        order: [[{ model: HRPayrollRun, as: 'run' }, 'payrollMonth', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listKpiReviews({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await HRKpiReview.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['periodStart', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createKpiReview(input, actorId) {
      return db.transaction(async (transaction) => {
        const employee = await HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        const weightedScore = input.metrics.reduce((sum, metric) => {
          const score = metric.target === 0
            ? (metric.actual > 0 ? 100 : 0)
            : Math.min(100, metric.actual / metric.target * 100);
          return sum + score * metric.weight / 100;
        }, 0);
        return plain(await HRKpiReview.create({
          id: idGenerator(),
          ...input,
          score: weightedScore.toFixed(2),
          status: 'submitted',
          createdBy: actorId
        }, { transaction }));
      });
    },

    async approveKpiReview(id, actorId) {
      return db.transaction(async (transaction) => {
        const review = await HRKpiReview.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!review) throw new AppError(404, 'HR_KPI_REVIEW_NOT_FOUND', 'Review KPI tidak ditemukan');
        if (review.status !== 'submitted') throw new AppError(409, 'HR_KPI_INVALID_STATE', 'Review KPI tidak menunggu persetujuan');
        if (review.createdBy === actorId || review.employee?.userId === actorId) {
          throw new AppError(403, 'HR_SELF_APPROVAL', 'Pembuat atau karyawan yang dinilai tidak dapat menyetujui review KPI');
        }
        await review.update({ status: 'approved', approvedBy: actorId, approvedAt: new Date() }, { transaction });
        return plain(review);
      });
    },

    async listJobOpenings({ page = 1, limit = 20, search = '', status = 'all' } = {}) {
      const result = await HRJobOpening.findAndCountAll({
        where: {
          ...(status === 'all' ? {} : { status }),
          ...(search ? {
            [Op.or]: [
              { title: { [Op.iLike]: `%${search}%` } },
              { department: { [Op.iLike]: `%${search}%` } }
            ]
          } : {})
        },
        order: [['openingDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createJobOpening(input, actorId) {
      return plain(await HRJobOpening.create({ id: idGenerator(), ...input, createdBy: actorId }));
    },

    async listCandidates({ page = 1, limit = 20, search = '', stage = 'all', openingId } = {}) {
      const result = await HRCandidate.findAndCountAll({
        where: {
          ...(stage === 'all' ? {} : { stage }),
          ...(openingId ? { openingId } : {}),
          ...(search ? {
            [Op.or]: [
              { fullName: { [Op.iLike]: `%${search}%` } },
              { email: { [Op.iLike]: `%${search}%` } }
            ]
          } : {})
        },
        include: [{ model: HRJobOpening, as: 'opening', attributes: ['id', 'title', 'department'], required: false }],
        order: [['appliedAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createCandidate(input) {
      if (input.openingId) {
        const opening = await HRJobOpening.findByPk(input.openingId);
        if (!opening || opening.status !== 'open') {
          throw new AppError(404, 'HR_JOB_OPENING_NOT_FOUND', 'Lowongan aktif tidak ditemukan');
        }
      }
      return plain(await HRCandidate.create({ id: idGenerator(), ...input }));
    },

    async updateCandidate(id, input) {
      const candidate = await HRCandidate.findByPk(id);
      if (!candidate) throw new AppError(404, 'HR_CANDIDATE_NOT_FOUND', 'Kandidat tidak ditemukan');
      await candidate.update(input);
      return plain(candidate);
    },

    async listLifecycleTasks({ page = 1, limit = 20, lifecycleType = 'all', status = 'all' } = {}) {
      const result = await HRLifecycleTask.findAndCountAll({
        where: {
          ...(lifecycleType === 'all' ? {} : { lifecycleType }),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createLifecycleTask(input, actorId) {
      const [employee, assignee] = await Promise.all([
        HREmployee.findByPk(input.employeeId),
        input.assignedTo ? User.findByPk(input.assignedTo) : null
      ]);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      if (input.assignedTo && !assignee) throw new AppError(404, 'HR_ASSIGNEE_NOT_FOUND', 'Akun penanggung jawab tidak ditemukan');
      return plain(await HRLifecycleTask.create({
        id: idGenerator(), ...input, createdBy: actorId, status: 'pending'
      }));
    },

    async updateLifecycleTask(id, input) {
      const task = await HRLifecycleTask.findByPk(id);
      if (!task) throw new AppError(404, 'HR_LIFECYCLE_TASK_NOT_FOUND', 'Tugas onboarding/offboarding tidak ditemukan');
      await task.update({
        ...input,
        completedAt: input.status === 'completed' ? new Date() : null
      });
      return plain(task);
    },

    async listEmployeeDocuments({ page = 1, limit = 20, employeeId, status = 'active' } = {}) {
      const result = await HREmployeeDocument.findAndCountAll({
        where: {
          ...(employeeId ? { employeeId } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['expiryDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createEmployeeDocument(input, actorId) {
      const employee = await HREmployee.findByPk(input.employeeId);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      return plain(await HREmployeeDocument.create({
        id: idGenerator(), ...input, status: 'active', createdBy: actorId
      }));
    },

    async getEmployeeDocumentFile(id) {
      const document = await HREmployeeDocument.findByPk(id);
      if (!document || document.status !== 'active') {
        throw new AppError(404, 'HR_DOCUMENT_NOT_FOUND', 'Dokumen aktif tidak ditemukan');
      }
      return plain(document);
    },

    async archiveEmployeeDocument(id) {
      const document = await HREmployeeDocument.findByPk(id);
      if (!document) throw new AppError(404, 'HR_DOCUMENT_NOT_FOUND', 'Dokumen karyawan tidak ditemukan');
      await document.update({ status: 'archived' });
      return plain(document);
    },

    async listTrainingPrograms({ page = 1, limit = 20, active } = {}) {
      const result = await HRTrainingProgram.findAndCountAll({
        where: active === undefined ? {} : { active },
        order: [['startDate', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createTrainingProgram(input, actorId) {
      return plain(await HRTrainingProgram.create({ id: idGenerator(), ...input, createdBy: actorId }));
    },

    async listTrainingEnrollments({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await HRTrainingEnrollment.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: HRTrainingProgram, as: 'program', attributes: ['id', 'title', 'provider'] },
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }
        ],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createTrainingEnrollment(input, actorId) {
      const [employee, program] = await Promise.all([
        HREmployee.findByPk(input.employeeId),
        HRTrainingProgram.findByPk(input.programId)
      ]);
      if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
      if (!program || !program.active) throw new AppError(404, 'HR_TRAINING_PROGRAM_NOT_FOUND', 'Program pelatihan aktif tidak ditemukan');
      const existing = await HRTrainingEnrollment.findOne({
        where: { employeeId: employee.id, programId: program.id }
      });
      if (existing) throw new AppError(409, 'HR_TRAINING_ENROLLMENT_EXISTS', 'Karyawan sudah terdaftar pada program ini');
      return plain(await HRTrainingEnrollment.create({
        id: idGenerator(), ...input, status: 'planned', createdBy: actorId
      }));
    },

    async updateTrainingEnrollment(id, input) {
      const enrollment = await HRTrainingEnrollment.findByPk(id);
      if (!enrollment) throw new AppError(404, 'HR_TRAINING_ENROLLMENT_NOT_FOUND', 'Pendaftaran pelatihan tidak ditemukan');
      await enrollment.update({
        ...input,
        completionDate: input.status === 'completed'
          ? input.completionDate ?? jakartaDate()
          : input.completionDate
      });
      return plain(enrollment);
    },

    async getReports() {
      const [employeeStatuses, attendanceStatuses, leaveStatuses, approvedPayroll, candidateStages, trainingStatuses] =
        await Promise.all([
          HREmployee.count({ group: ['status'] }),
          HRAttendanceRecord.count({
            where: { attendanceDate: { [Op.gte]: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10) } },
            group: ['status']
          }),
          HRLeaveRequest.count({ group: ['status'] }),
          HRPayrollRun.findAll({
            where: { status: 'approved' },
            attributes: ['payrollMonth', 'employeeCount', 'grossTotal', 'deductionTotal', 'netTotal'],
            order: [['payrollMonth', 'DESC']],
            limit: 12,
            raw: true
          }),
          HRCandidate.count({ group: ['stage'] }),
          HRTrainingEnrollment.count({ group: ['status'] })
        ]);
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
      const actorEmployee = await HREmployee.findOne({ where: { userId: actorId } });
      const [leave, overtime, payroll, kpi] = await Promise.all([
        HRLeaveRequest.findAll({
          where: { status: 'pending', ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {}) },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        }),
        HROvertimeRequest.findAll({
          where: { status: 'pending', ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {}) },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        }),
        HRPayrollRun.findAll({
          where: { status: 'draft', preparedBy: { [Op.ne]: actorId } },
          order: [['payrollMonth', 'ASC']],
          limit: 100
        }),
        HRKpiReview.findAll({
          where: {
            status: 'submitted',
            createdBy: { [Op.ne]: actorId },
            ...(actorEmployee ? { employeeId: { [Op.ne]: actorEmployee.id } } : {})
          },
          include: [{ model: HREmployee, as: 'employee', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 100
        })
      ]);
      return [
        ...leave.map((item) => ({ id: item.id, type: 'leave', title: 'Permohonan cuti', subject: item.employee?.fullName, summary: `${item.startDate} – ${item.endDate}`, createdAt: item.createdAt })),
        ...overtime.map((item) => ({ id: item.id, type: 'overtime', title: 'Permohonan lembur', subject: item.employee?.fullName, summary: `${item.workDate} · ${item.hours} jam`, createdAt: item.createdAt })),
        ...payroll.map((item) => ({ id: item.id, type: 'payroll', title: 'Finalisasi payroll', subject: item.payrollMonth, summary: `${item.employeeCount} karyawan · netto ${item.netTotal}`, createdAt: item.createdAt })),
        ...kpi.map((item) => ({ id: item.id, type: 'kpi', title: 'Review KPI', subject: item.employee?.fullName, summary: `${item.periodStart} – ${item.periodEnd} · skor ${item.score}`, createdAt: item.createdAt }))
      ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    },

    async listOrgStructure() {
      const today = jakartaDate();
      const [units, positions, assignments] = await Promise.all([
        HROrgUnit.findAll({
          where: { active: true },
          include: [
            { model: HROrgUnit, as: 'parent', attributes: ['id', 'code', 'name'], required: false },
            { model: HREmployee, as: 'manager', attributes: ['id', 'employeeCode', 'fullName'], required: false }
          ],
          order: [['name', 'ASC']]
        }),
        HRPosition.findAll({ where: { active: true }, order: [['title', 'ASC']] }),
        HREmployeeAssignment.findAll({
          where: {
            effectiveFrom: { [Op.lte]: today },
            [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: today } }]
          },
          include: [
            { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'], required: true },
            { model: HROrgUnit, as: 'orgUnit', attributes: ['id', 'code', 'name'], required: true },
            { model: HRPosition, as: 'position', attributes: ['id', 'code', 'title', 'grade'], required: true },
            { model: HREmployee, as: 'manager', attributes: ['id', 'employeeCode', 'fullName'], required: false }
          ],
          order: [['effectiveFrom', 'DESC']]
        })
      ]);
      return {
        orgUnits: units.map(plain),
        positions: positions.map(plain),
        assignments: assignments.map(plain)
      };
    },

    async createOrgUnit(input) {
      if (input.parentId) {
        const parent = await HROrgUnit.findByPk(input.parentId);
        if (!parent || !parent.active) throw new AppError(404, 'HR_ORG_PARENT_NOT_FOUND', 'Unit organisasi induk aktif tidak ditemukan');
      }
      if (input.managerEmployeeId) {
        const manager = await HREmployee.findByPk(input.managerEmployeeId);
        if (!manager || manager.status !== 'active') throw new AppError(404, 'HR_MANAGER_NOT_FOUND', 'Manajer aktif tidak ditemukan');
      }
      return plain(await HROrgUnit.create({ id: idGenerator(), ...input }));
    },

    async createPosition(input) {
      return plain(await HRPosition.create({ id: idGenerator(), ...input }));
    },

    async assignEmployeePosition(input, actorId) {
      return db.transaction(async (transaction) => {
        const [employee, orgUnit, position, manager] = await Promise.all([
          HREmployee.findByPk(input.employeeId, { transaction, lock: transaction.LOCK.UPDATE }),
          HROrgUnit.findByPk(input.orgUnitId, { transaction }),
          HRPosition.findByPk(input.positionId, { transaction }),
          input.managerEmployeeId
            ? HREmployee.findByPk(input.managerEmployeeId, { transaction })
            : null
        ]);
        if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
        if (!orgUnit?.active) throw new AppError(404, 'HR_ORG_UNIT_NOT_FOUND', 'Unit organisasi aktif tidak ditemukan');
        if (!position?.active) throw new AppError(404, 'HR_POSITION_NOT_FOUND', 'Jabatan aktif tidak ditemukan');
        if (input.managerEmployeeId && (!manager || manager.status !== 'active')) {
          throw new AppError(404, 'HR_MANAGER_NOT_FOUND', 'Manajer aktif tidak ditemukan');
        }
        if (input.managerEmployeeId === employee.id) throw new AppError(400, 'HR_INVALID_MANAGER', 'Karyawan tidak dapat menjadi manajer dirinya sendiri');
        const overlapping = await HREmployeeAssignment.findAll({
          where: {
            employeeId: employee.id,
            [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: input.effectiveFrom } }]
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        for (const assignment of overlapping) {
          if (input.effectiveFrom <= assignment.effectiveFrom) {
            throw new AppError(409, 'HR_ASSIGNMENT_OVERLAP', 'Tanggal penempatan baru bertumpang tindih dengan penempatan yang sudah ada');
          }
        }
        for (const assignment of overlapping) {
          await assignment.update({ effectiveTo: previousDate(input.effectiveFrom) }, { transaction });
        }
        return plain(await HREmployeeAssignment.create({
          id: idGenerator(), ...input, assignedBy: actorId
        }, { transaction }));
      });
    },

    async getLeaveBalances({ year = new Date().getFullYear() } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;
      const [employees, policies, requests] = await Promise.all([
        employee ? [employee] : HREmployee.findAll({
          where: { status: 'active' },
          attributes: ['id', 'employeeCode', 'fullName', 'department', 'annualLeaveDays'],
          order: [['fullName', 'ASC']]
        }),
        HRLeavePolicy.findAll({ where: { active: true }, order: [['name', 'ASC']] }),
        HRLeaveRequest.findAll({
          where: {
            ...(employee ? { employeeId: employee.id } : {}),
            status: 'approved',
            startDate: { [Op.gte]: yearStart, [Op.lte]: yearEnd }
          },
          attributes: ['employeeId', 'policyId', 'requestedDays']
        })
      ]);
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
      const requests = await HRLeaveRequest.findAll({
        where: {
          status: 'approved',
          startDate: { [Op.lte]: to },
          endDate: { [Op.gte]: from }
        },
        include: [
          { model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] },
          { model: HRLeavePolicy, as: 'policy', attributes: ['id', 'name', 'paid'] }
        ],
        order: [['startDate', 'ASC']]
      });
      return requests.map(plain);
    },

    async listExpenseClaims({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await HRExpenseClaim.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createExpenseClaim(input, userId) {
      const employee = await getEmployeeForUser(userId);
      return plain(await HRExpenseClaim.create({
        id: idGenerator(),
        employeeId: employee.id,
        ...input,
        status: 'pending'
      }));
    },

    async decideExpenseClaim(id, actorId, decision, decisionNote = null) {
      return db.transaction(async (transaction) => {
        const claim = await HRExpenseClaim.findByPk(id, {
          include: [{ model: HREmployee, as: 'employee' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!claim) throw new AppError(404, 'HR_EXPENSE_CLAIM_NOT_FOUND', 'Klaim reimbursement tidak ditemukan');
        if (claim.employee?.userId === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan tidak dapat menyetujui klaimnya sendiri');
        if (decision === 'paid') {
          if (claim.status !== 'approved') throw new AppError(409, 'HR_EXPENSE_INVALID_STATE', 'Hanya klaim yang disetujui dapat ditandai dibayar');
          await claim.update({ status: 'paid', paidAt: new Date() }, { transaction });
        } else {
          if (claim.status !== 'pending') throw new AppError(409, 'HR_EXPENSE_INVALID_STATE', 'Klaim sudah diproses');
          await claim.update({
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
      return HRKpiTemplate.findAll({ where: { active: true }, order: [['name', 'ASC']] });
    },

    async createKpiTemplate(input, actorId) {
      const totalWeight = input.metrics.reduce((sum, metric) => sum + Number(metric.weight), 0);
      if (Math.abs(totalWeight - 100) > 0.001) {
        throw new AppError(400, 'HR_INVALID_KPI_TEMPLATE', 'Bobot KPI template harus berjumlah 100');
      }
      return plain(await HRKpiTemplate.create({ id: idGenerator(), ...input, createdBy: actorId }));
    },

    async listDevelopmentPlans({ page = 1, limit = 20, status = 'all' } = {}, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const result = await HRDevelopmentPlan.findAndCountAll({
        where: {
          ...(employee ? { employeeId: employee.id } : {}),
          ...(status === 'all' ? {} : { status })
        },
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createDevelopmentPlan(input, actorId) {
      const employee = await HREmployee.findByPk(input.employeeId);
      if (!employee || employee.status !== 'active') throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
      return plain(await HRDevelopmentPlan.create({ id: idGenerator(), ...input, createdBy: actorId, status: 'planned' }));
    },

    async updateDevelopmentPlan(id, input, userId = null) {
      const employee = userId ? await getEmployeeForUser(userId) : null;
      const plan = await HRDevelopmentPlan.findByPk(id);
      if (!plan || (employee && plan.employeeId !== employee.id)) {
        throw new AppError(404, 'HR_DEVELOPMENT_PLAN_NOT_FOUND', 'Rencana pengembangan tidak ditemukan');
      }
      await plan.update(input);
      return plain(plan);
    },

    async listPayrollComponents({ page = 1, limit = 20, employeeId } = {}) {
      const result = await HREmployeePayrollComponent.findAndCountAll({
        where: employeeId ? { employeeId } : {},
        include: [{ model: HREmployee, as: 'employee', attributes: ['id', 'employeeCode', 'fullName', 'department'] }],
        order: [['effectiveFrom', 'DESC'], ['createdAt', 'DESC']],
        ...pageOptions({ page, limit }),
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async createPayrollComponent(input, actorId) {
      const employee = await HREmployee.findByPk(input.employeeId);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      return plain(await HREmployeePayrollComponent.create({ id: idGenerator(), ...input, createdBy: actorId }));
    },

    async archivePayrollComponent(id) {
      const component = await HREmployeePayrollComponent.findByPk(id);
      if (!component) throw new AppError(404, 'HR_PAYROLL_COMPONENT_NOT_FOUND', 'Komponen payroll tidak ditemukan');
      await component.update({ active: false });
      return plain(component);
    },

    async savePayoutAccount(employeeId, input, actorId) {
      const employee = await HREmployee.findByPk(employeeId);
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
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
        updatedBy: actorId
      };
      const [account, created] = await HREmployeePayoutAccount.findOrCreate({
        where: { employeeId },
        defaults: { employeeId, ...values }
      });
      if (!created) await account.update(values);
      return {
        employeeId,
        bankName: input.bankName,
        accountHolder: input.accountHolder,
        accountNumberMasked: `••••${input.accountNumber.slice(-4)}`
      };
    },

    async exportPayrollBankCsv(id) {
      const run = await HRPayrollRun.findByPk(id, {
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          include: [{
            model: HREmployee,
            as: 'employee',
            attributes: ['id', 'employeeCode', 'fullName'],
            include: [{ model: HREmployeePayoutAccount, as: 'payoutAccount', required: false }]
          }]
        }]
      });
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll run tidak ditemukan');
      if (run.status !== 'approved') throw new AppError(409, 'HR_PAYROLL_INVALID_STATE', 'Ekspor bank hanya tersedia untuk payroll yang disetujui');
      const key = payoutEncryptionKey();
      const lines = ['employee_code,employee_name,bank_name,account_holder,account_number,amount,reference'];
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
        lines.push([
          line.employee.employeeCode,
          line.employee.fullName,
          payout.bankName,
          payout.accountHolder,
          accountNumber,
          line.netPay,
          `PAYROLL-${run.payrollMonth}`
        ].map(csvCell).join(','));
      }
      return lines.join('\r\n');
    },

    async getPayrollTaxReport(year) {
      const runs = await HRPayrollRun.findAll({
        where: {
          status: 'approved',
          payrollMonth: { [Op.between]: [`${year}-01-01`, `${year}-12-01`] }
        },
        include: [{
          model: HRPayrollLine,
          as: 'lines',
          attributes: ['pph21', 'bpjsHealthEmployee', 'bpjsJhtEmployee', 'bpjsJpEmployee', 'bpjsEmployerTotal']
        }],
        order: [['payrollMonth', 'ASC']]
      });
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
      const result = await AuditLog.findAndCountAll({
        where: { path: { [Op.iLike]: '%/hris/%' } },
        attributes: ['id', 'userId', 'actorRole', 'action', 'resourceType', 'resourceId', 'method', 'path', 'statusCode', 'outcome', 'createdAt'],
        order: [['createdAt', 'DESC']],
        ...pageOptions({ page, limit })
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    }
  };
}

export const hrisService = createHrisService();
