import { QueryTypes, Op, fn, col, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HREmployee, StoreBranch, HRAttendanceRecord, HRShiftSwapRequest, HRShiftStaffingRequirement, HROvertimeBudget, HREmployeeAssignment, HRLeaveRequest, HRShiftAssignment, HRShiftTemplate } from '../config/models.js';
import { updateReturning, upsertReturning, insertReturning } from './model-rows.js';
/**
 * SQL of hr-workforce-planning-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class HrWorkforcePlanningRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  employeeForUser(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id', 'fullName'], where: { userId: params.userId, status: 'active' }, raw: true, transaction });
  }
  listSchedule(params = {}, transaction = undefined) {
    return HRShiftAssignment.findAll({
      attributes: ['id', 'workDate', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'employeeId',
        [col('employee.employee_code'), 'employeeCode'], [col('employee.full_name'), 'employeeName'], [col('shift.id'), 'shiftId'],
        [col('shift.name'), 'shiftName'], [col('shift.start_time'), 'startTime'], [col('shift.end_time'), 'endTime'], 'notes'],
      include: [...this.scheduleIncludes(), { model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: {
        workDate: { [Op.between]: [params.from, params.to] },
        ...(params.branchId == null ? {} : { branchId: params.branchId })
      },
      order: [['workDate', 'ASC'], [col('branch.code'), 'ASC'], [col('shift.start_time'), 'ASC'], [col('employee.full_name'), 'ASC']],
      raw: true,
      transaction
    });
  }
  setRequirement(params = {}, transaction = undefined) {
    return upsertReturning(HRShiftStaffingRequirement, { id: params.id, branchId: params.branchId, shiftId: params.shiftId, dayOfWeek: params.dayOfWeek, requiredCount: params.requiredCount, updatedBy: params.userId }, ['branchId', 'shiftId', 'dayOfWeek'], ['requiredCount', 'updatedBy'], { transaction }, ['id', 'branchId', 'shiftId', 'dayOfWeek', 'requiredCount', 'updatedAt']);
  }
  listRequirements(params = {}, transaction = undefined) {
    return HRShiftStaffingRequirement.findAll({
      attributes: ['id', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'shiftId',
        [col('shift.name'), 'shiftName'], 'dayOfWeek', 'requiredCount'],
      include: this.scheduleIncludes(),
      where: params.branchId == null ? {} : { branchId: params.branchId },
      order: [[col('branch.code'), 'ASC'], ['dayOfWeek', 'ASC'], [col('shift.start_time'), 'ASC']],
      raw: true,
      transaction
    });
  }
  coverageReport(params = {}, transaction = undefined) {
    return this.db.query(`WITH days AS (
        SELECT generate_series(CAST(:from AS date), CAST(:to AS date), interval '1 day')::date AS work_date
      )
      SELECT d.work_date AS "workDate", r.branch_id AS "branchId", b.code AS "branchCode",
        b.name AS "branchName", s.id AS "shiftId", s.name AS "shiftName",
        r.required_count AS "requiredCount",
        COUNT(DISTINCT a.employee_id) AS "scheduledCount",
        COUNT(DISTINCT a.employee_id) FILTER (WHERE l.id IS NOT NULL) AS "leaveCount",
        COUNT(DISTINCT a.employee_id) FILTER (WHERE ar.check_in_at IS NOT NULL OR ar.status IN ('present', 'late')) AS "attendedCount",
        GREATEST(r.required_count - COUNT(DISTINCT a.employee_id), 0) AS "scheduleGap",
        GREATEST(r.required_count - (COUNT(DISTINCT a.employee_id) - COUNT(DISTINCT a.employee_id) FILTER (WHERE l.id IS NOT NULL)), 0) AS "leaveCoverageGap",
        GREATEST(r.required_count - COUNT(DISTINCT a.employee_id) FILTER (WHERE ar.check_in_at IS NOT NULL OR ar.status IN ('present', 'late')), 0) AS "attendanceGap"
      FROM days d JOIN hr_shift_staffing_requirements r ON r.day_of_week = EXTRACT(DOW FROM d.work_date)::int
      JOIN store_branches b ON b.id = r.branch_id JOIN hr_shift_templates s ON s.id = r.shift_id
      LEFT JOIN hr_shift_assignments a ON a.branch_id = r.branch_id AND a.shift_id = r.shift_id AND a.work_date = d.work_date
      LEFT JOIN hr_attendance_records ar ON ar.shift_assignment_id = a.id
      LEFT JOIN hr_leave_requests l ON l.employee_id = a.employee_id AND l.status = 'approved'
        AND d.work_date BETWEEN l.start_date AND l.end_date
      WHERE (:branchId::uuid IS NULL OR r.branch_id = :branchId)
      GROUP BY d.work_date, r.branch_id, b.code, b.name, s.id, s.name, s.start_time, r.required_count
      ORDER BY d.work_date, b.code, s.start_time`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  createShiftAssignmentEmployees(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id'], where: { id: params.employeeId, status: 'active' }, raw: true, transaction });
  }
  /** One assignment per employee and day: a new one replaces the shift, branch and notes of the existing one. */
  createShiftAssignmentInsertShiftAssignments(params = {}, transaction = undefined) {
    return upsertReturning(HRShiftAssignment, {
      id: params.id, employeeId: params.employeeId, shiftId: params.shiftId, branchId: params.branchId,
      workDate: params.workDate, notes: params.notes, assignedBy: params.userId
    }, ['employeeId', 'workDate'], ['shiftId', 'branchId', 'notes', 'assignedBy'], { transaction },
    ['id', 'employeeId', 'shiftId', 'branchId', 'workDate', 'notes']);
  }
  generateRecurringRosterStoreBranches(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id'], where: { id: params.branchId, active: true }, raw: true, transaction });
  }
  generateRecurringRosterEmployees(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id', 'employeeCode'], where: { status: 'active' }, order: [['employeeCode', 'ASC']], raw: true, transaction });
  }
  generateRecurringRosterShiftTemplates(params = {}, transaction = undefined) {
    return HRShiftTemplate.findAll({
      attributes: ['id', 'name'], where: { active: true, name: { [Op.like]: 'Kantor 24 Jam - %' } },
      order: [['startTime', 'ASC'], ['name', 'ASC']], raw: true, transaction
    });
  }
  generateRecurringRosterLeaveRequests(params = {}, transaction = undefined) {
    return HRLeaveRequest.findAll({
      attributes: ['employeeId', 'startDate', 'endDate'],
      where: { status: 'approved', startDate: { [Op.lte]: params.endDate }, endDate: { [Op.gte]: params.startDate } },
      raw: true,
      transaction
    });
  }
  listMySchedule(params = {}, transaction = undefined) {
    return HRShiftAssignment.findAll({
      attributes: ['id', 'workDate', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'],
        [col('shift.id'), 'shiftId'], [col('shift.name'), 'shiftName'], [col('shift.start_time'), 'startTime'], [col('shift.end_time'), 'endTime']],
      include: this.scheduleIncludes(),
      where: { employeeId: params.employeeId, workDate: { [Op.between]: [params.from, params.to], [Op.gte]: literal('CURRENT_DATE') } },
      order: [['workDate', 'ASC'], [col('shift.start_time'), 'ASC']],
      raw: true,
      transaction
    });
  }
  /**
   * Same-day, same-branch shifts of other active employees the employee could swap with, for the employee's upcoming
   * shifts in the period; pairs where either shift already has a check-in are left out. By date, then colleague name.
   */
  async listSwapOptions(params = {}, transaction = undefined) {
    const own = await HRShiftAssignment.findAll({
      attributes: ['id', 'workDate', 'branchId', [col('branch.code'), 'branchCode'], [col('shift.name'), 'shiftName']],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }, { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }],
      where: { employeeId: params.employeeId, workDate: { [Op.between]: [params.from, params.to], [Op.gte]: literal('CURRENT_DATE') } },
      order: [['workDate', 'ASC']], raw: true, transaction
    });
    if (!own.length) return [];
    const targets = await HRShiftAssignment.findAll({
      attributes: ['id', 'workDate', 'branchId', [col('employee.full_name'), 'fullName'], [col('employee.employee_code'), 'employeeCode'], [col('shift.name'), 'shiftName']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true, where: { status: 'active' } },
        { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
      ],
      where: {
        employeeId: { [Op.ne]: params.employeeId },
        [Op.or]: own.map((assignment) => ({ branchId: assignment.branchId, workDate: assignment.workDate }))
      },
      order: [[col('employee.full_name'), 'ASC']], raw: true, transaction
    });
    const started = new Set((await HRAttendanceRecord.findAll({
      attributes: ['shiftAssignmentId'],
      where: { shiftAssignmentId: { [Op.in]: [...own, ...targets].map((assignment) => assignment.id) }, checkInAt: { [Op.ne]: null } }, raw: true, transaction
    })).map((row) => row.shiftAssignmentId));
    return own.filter((assignment) => !started.has(assignment.id)).flatMap((assignment) => targets
      .filter((target) => target.branchId === assignment.branchId && target.workDate === assignment.workDate && !started.has(target.id))
      .map((target) => ({
        requesterAssignmentId: assignment.id, workDate: assignment.workDate, branchId: assignment.branchId, branchCode: assignment.branchCode,
        requesterShift: assignment.shiftName, targetAssignmentId: target.id, targetName: target.fullName, targetEmployeeCode: target.employeeCode,
        targetShift: target.shiftName
      })));
  }
  createSwapRequestShiftAssignments(params = {}, transaction = undefined) {
    return this.lockAssignments(params, transaction);
  }
  createSwapRequestAttendanceRecords(params = {}, transaction = undefined) {
    return HRAttendanceRecord.findAll({ attributes: ['id'], where: { shiftAssignmentId: params.ids, checkInAt: { [Op.ne]: null } }, limit: 1, raw: true, transaction });
  }
  /** Resolves to `[[request], { rowCount: 1 }]`, the shape of the untyped INSERT ... RETURNING it replaced. */
  async createSwapRequestInsertShiftSwapRequests(params = {}, transaction = undefined) {
    const rows = await insertReturning(HRShiftSwapRequest, {
      id: params.id, requesterEmployeeId: params.employeeId, requesterAssignmentId: params.requesterAssignmentId,
      targetAssignmentId: params.targetAssignmentId, reason: params.reason
    }, { transaction }, ['id', 'status', 'createdAt']);
    return [rows, { rowCount: rows.length }];
  }
  /**
   * Latest 200 shift swap requests: all of them for admins, otherwise those of employees the user manages (a manager
   * assignment in effect on the shift date).
   */
  async listSwapRequests(params = {}, transaction = undefined) {
    let requesterIds = null;
    let managedPeriods = [];
    if (params.isAdmin !== true) {
      const managers = await HREmployee.findAll({ attributes: ['id'], where: { userId: params.userId ?? null }, raw: true, transaction });
      if (!managers.length) return [];
      managedPeriods = await HREmployeeAssignment.findAll({
        attributes: ['employeeId', 'effectiveFrom', 'effectiveTo'], where: { managerEmployeeId: { [Op.in]: managers.map((manager) => manager.id) } }, raw: true, transaction
      });
      requesterIds = [...new Set(managedPeriods.map((period) => period.employeeId))];
      if (!requesterIds.length) return [];
    }
    const rows = await HRShiftSwapRequest.findAll({
      attributes: ['id', 'status', 'reason', 'decisionNote', 'createdAt', 'decidedAt', [col('requester.id'), 'requesterEmployeeId'], [col('requester.full_name'), 'requesterName'],
        [col('targetAssignment->employee.id'), 'targetEmployeeId'], [col('targetAssignment->employee.full_name'), 'targetName'],
        [col('requesterAssignment.work_date'), 'workDate'], [col('requesterAssignment.branch_id'), 'branchId'], [col('requesterAssignment->branch.code'), 'branchCode'],
        [col('requesterAssignment->shift.name'), 'requesterShift'], [col('targetAssignment->shift.name'), 'targetShift'], 'requesterAssignmentId', 'targetAssignmentId'],
      include: [
        { model: HREmployee, as: 'requester', attributes: [], required: true },
        { model: HRShiftAssignment, as: 'requesterAssignment', attributes: [], required: true, include: [
          { model: StoreBranch, as: 'branch', attributes: [], required: true }, { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
        ] },
        { model: HRShiftAssignment, as: 'targetAssignment', attributes: [], required: true, include: [
          { model: HREmployee, as: 'employee', attributes: [], required: true }, { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
        ] }
      ],
      where: requesterIds ? { requesterEmployeeId: { [Op.in]: requesterIds } } : {},
      order: [['createdAt', 'DESC']], ...(requesterIds ? {} : { limit: 200 }), subQuery: false, raw: true, transaction
    });
    if (!requesterIds) return rows;
    const managed = (row) => managedPeriods.some((period) => period.employeeId === row.requesterEmployeeId
      && String(period.effectiveFrom) <= String(row.workDate) && (period.effectiveTo == null || String(period.effectiveTo) >= String(row.workDate)));
    return rows.filter(managed).slice(0, 200);
  }
  decideSwapRequestShiftSwapRequests(params = {}, transaction = undefined) {
    return HRShiftSwapRequest.findAll({ attributes: ['id', ['requester_employee_id', 'requester_employee_id'], ['requester_assignment_id', 'requester_assignment_id'], ['target_assignment_id', 'target_assignment_id'], 'reason', 'status', ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  decideSwapRequestEmployees(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: [['user_id', 'user_id']], where: { id: params.employeeId }, raw: true, transaction });
  }
  decideSwapRequestShiftAssignments(params = {}, transaction = undefined) {
    return HRShiftAssignment.findAll({
      attributes: [[col('employee.user_id'), 'user_id']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { id: params.assignmentId },
      raw: true,
      transaction
    });
  }
  statementEmployees(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id'], where: { userId: params.managerId, status: 'active' }, raw: true, transaction });
  }
  /** The manager assignment of the requester that is in force on the date of the requester's shift. */
  async statementEmployeeAssignments(params = {}, transaction = undefined) {
    const shift = await HRShiftAssignment.findOne({ attributes: ['workDate'], where: { id: params.requesterAssignmentId }, raw: true, transaction });
    if (!shift) return [];
    return HREmployeeAssignment.findAll({
      attributes: ['id'],
      where: {
        managerEmployeeId: params.managerEmployeeId,
        employeeId: params.employeeId,
        effectiveFrom: { [Op.lte]: shift.workDate },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: shift.workDate } }]
      },
      limit: 1,
      raw: true,
      transaction
    });
  }
  statementShiftAssignments(params = {}, transaction = undefined) {
    return this.lockAssignments(params, transaction);
  }
  statementAttendanceRecords(params = {}, transaction = undefined) {
    return HRAttendanceRecord.findAll({ attributes: ['id'], where: { shiftAssignmentId: params.ids, checkInAt: { [Op.ne]: null } }, limit: 1, raw: true, transaction });
  }
  /** Swaps the shifts of two locked assignments. Resolves to `[[], { rowCount }]` like the untyped UPDATE. */
  async statementUpdateShiftAssignments(params = {}, transaction = undefined) {
    const [first] = await HRShiftAssignment.update({ shiftId: params.secondShift }, { where: { id: params.firstId }, transaction });
    const [second] = await HRShiftAssignment.update({ shiftId: params.firstShift }, { where: { id: params.secondId }, transaction });
    return [[], { rowCount: first + second }];
  }
  statementUpdateShiftSwapRequests(params = {}, transaction = undefined) {
    return updateReturning(HRShiftSwapRequest, { status: params.status, decidedBy: params.managerId, decisionNote: params.decisionNote, decidedAt: fn('now') }, { where: { id: params.id }, transaction }, ['id', 'status', 'decisionNote', 'decidedAt']);
  }
  setOvertimeBudget(params = {}, transaction = undefined) {
    return upsertReturning(HROvertimeBudget, { id: params.id, branchId: params.branchId, budgetMonth: params.month, hoursBudget: params.hoursBudget, amountBudget: params.amountBudget, updatedBy: params.userId }, ['branchId', 'budgetMonth'], ['hoursBudget', 'amountBudget', 'updatedBy'], { transaction }, ['id', 'branchId', ['budgetMonth', 'month'], 'hoursBudget', 'amountBudget', 'updatedAt']);
  }
  overtimeBudgetReport(params = {}, transaction = undefined) {
    return this.db.query(`WITH actual AS (
        SELECT a.branch_id,
          COALESCE(SUM(o.hours), 0) AS hours_used,
          COALESCE(SUM((e.monthly_base_salary / 173.0) * o.hours * o.multiplier), 0) AS amount_used
        FROM hr_overtime_requests o JOIN hr_employees e ON e.id = o.employee_id
        LEFT JOIN hr_shift_assignments a ON a.employee_id = o.employee_id AND a.work_date = o.work_date
        WHERE o.status = 'approved' AND o.work_date >= CAST(:month AS date)
          AND o.work_date < (CAST(:month AS date) + interval '1 month')
          AND (CAST(:branchId AS uuid) IS NULL OR a.branch_id = :branchId)
        GROUP BY a.branch_id
      )
      SELECT b.id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
        COALESCE(x.hours_used, 0) AS "hoursUsed", COALESCE(x.amount_used, 0) AS "amountUsed",
        COALESCE(budget.hours_budget, 0) AS "hoursBudget", COALESCE(budget.amount_budget, 0) AS "amountBudget",
        CASE WHEN COALESCE(budget.hours_budget, 0) = 0 AND COALESCE(budget.amount_budget, 0) = 0 THEN 'not_configured'
          WHEN COALESCE(x.hours_used, 0) > budget.hours_budget OR COALESCE(x.amount_used, 0) > budget.amount_budget THEN 'over_budget'
          WHEN COALESCE(x.hours_used, 0) >= budget.hours_budget * .8 OR COALESCE(x.amount_used, 0) >= budget.amount_budget * .8 THEN 'warning'
          ELSE 'within_budget' END AS status
      FROM store_branches b LEFT JOIN actual x ON x.branch_id = b.id
      LEFT JOIN hr_overtime_budgets budget ON budget.branch_id = b.id AND budget.budget_month = :month
      WHERE (CAST(:branchId AS uuid) IS NULL OR b.id = :branchId) ORDER BY b.code`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  /** Inserts the shift assignments, skipping employees already scheduled that day; resolves to the inserted `[{ id }]`. */
  async statementInsertShiftAssignments(rows = [], transaction = undefined) {
    if (!rows.length) return [];
    const existing = await HRShiftAssignment.findAll({
      attributes: ['employeeId', 'workDate'],
      where: { [Op.or]: rows.map((row) => ({ employeeId: row.employeeId, workDate: row.workDate })) }, raw: true, transaction
    });
    const taken = new Set(existing.map((row) => `${row.employeeId}|${row.workDate}`));
    const fresh = rows.filter((row) => !taken.has(`${row.employeeId}|${row.workDate}`) && taken.add(`${row.employeeId}|${row.workDate}`));
    if (!fresh.length) return [];
    await HRShiftAssignment.bulkCreate(fresh.map((row) => ({
      id: row.id, employeeId: row.employeeId, shiftId: row.shiftId, branchId: row.branchId, workDate: row.workDate, assignedBy: row.userId, notes: row.notes
    })), { ignoreDuplicates: true, transaction });
    return fresh.map((row) => ({ id: row.id }));
  }
  /** Inserts staffing requirements, skipping branch/shift/weekday combinations that exist; resolves to the inserted `[{ id }]`. */
  async statementInsertShiftStaffingRequirements(rows = [], transaction = undefined) {
    if (!rows.length) return [];
    const existing = await HRShiftStaffingRequirement.findAll({
      attributes: ['branchId', 'shiftId', 'dayOfWeek'],
      where: { [Op.or]: rows.map((row) => ({ branchId: row.branchId, shiftId: row.shiftId, dayOfWeek: row.dayOfWeek })) }, raw: true, transaction
    });
    const key = (row) => `${row.branchId}|${row.shiftId}|${row.dayOfWeek}`;
    const taken = new Set(existing.map(key));
    const fresh = rows.filter((row) => !taken.has(key(row)) && taken.add(key(row)));
    if (!fresh.length) return [];
    await HRShiftStaffingRequirement.bulkCreate(fresh.map((row) => ({
      id: row.id, branchId: row.branchId, shiftId: row.shiftId, dayOfWeek: row.dayOfWeek, requiredCount: row.requiredCount, updatedBy: row.userId
    })), { ignoreDuplicates: true, transaction });
    return fresh.map((row) => ({ id: row.id }));
  }
  /** Includes and attributes shared by the schedule listings: branch and shift of each assignment. */
  scheduleIncludes() {
    return [
      { model: StoreBranch, as: 'branch', attributes: [], required: true },
      { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
    ];
  }
  /** The given assignments, locked in id order (so two swaps of the same pair cannot deadlock). */
  lockAssignments(params, transaction) {
    return HRShiftAssignment.findAll({
      attributes: ['id', ['employee_id', 'employee_id'], ['shift_id', 'shift_id'], ['branch_id', 'branch_id'], ['work_date', 'work_date']],
      where: { id: params.ids },
      order: [['id', 'ASC']],
      lock: true,
      raw: true,
      transaction
    });
  }
}
