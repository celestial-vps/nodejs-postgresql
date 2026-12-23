import { QueryTypes, fn, Op, Sequelize, col, literal, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HRCompensationChangeRequest, HRCompensationHistory, HRPayrollFinanceEntry, HRPayrollCorrection, HRPayrollRun, AccountingPeriod, AccountingJournal, AccountingJournalLine, HRPayrollPeriodReopenRequest, HRPayrollCloseChecklist, HREmployee, HRJobOpening, HRTrainingProgram, HRExpensePolicy, HRExpenseApprovalTier, HRTravelAdvance, HREmployeeLoan, HRBenefitPlan, HREmployeeBenefit, HRBenefitInvoice, HREmployeeTaxDocument, HRTravelPolicy, AccountingAccount, HRPayrollLiabilitySettlement, User, HRPayrollLine, HREmployeePayoutAccount, HRShiftAssignment, HRShiftTemplate, HRAttendanceRecord, HRWorkforceBudget, HRCandidate, HRTrainingEnrollment, HROvertimeRequest, HREmployeeDocument, HREmployeeCredential, HRExpenseClaim } from '../config/models.js';
import { insertReturning, fromJsonText, updateReturning, isDistinctFrom, columnAliases, columnAttributes, decimalSubtract, compareDecimals, pickColumns } from './model-rows.js';
/**
 * SQL of hris-financial-operations-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class HrisFinancialOperationsRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  requestCompensationChangeEmployees(params = {}, transaction = undefined) {
    return HREmployee.findOne({ attributes: columnAttributes(HREmployee), where: { id: params.id }, lock: true, raw: true, transaction });
  }
  requestCompensationChangeCompensationChangeRequests(params = {}, transaction = undefined) {
    return HRCompensationChangeRequest.findOne({ attributes: ['id'], where: { employeeId: params.id, status: 'pending' }, limit: 1, raw: true, transaction });
  }
  requestCompensationChangeInsertCompensationChangeRequests(params = {}, transaction = undefined) {
    return insertReturning(HRCompensationChangeRequest, { id: params.id, employeeId: params.employeeId, oldSalary: params.oldSalary, newSalary: params.newSalary, oldAllowance: params.oldAllowance, newAllowance: params.newAllowance, effectiveDate: params.effectiveDate, reason: params.reason, requestedBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['oldSalary', 'old_salary'], ['newSalary', 'new_salary'], ['oldAllowance', 'old_allowance'], ['newAllowance', 'new_allowance'], ['effectiveDate', 'effective_date'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['decidedAt', 'decided_at'], ['appliedAt', 'applied_at'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  decideCompensationChangeCompensationChangeRequests(params = {}, transaction = undefined) {
    return HRCompensationChangeRequest.findOne({ attributes: ['id', ['employee_id', 'employee_id'], ['old_salary', 'old_salary'], ['new_salary', 'new_salary'], ['old_allowance', 'old_allowance'], ['new_allowance', 'new_allowance'], ['effective_date', 'effective_date'], 'reason', 'status', ['requested_by', 'requested_by'], ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['applied_at', 'applied_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  decideCompensationChangeUpdateCompensationChangeRequests(params = {}, transaction = undefined) {
    return HRCompensationChangeRequest.update({ status: 'rejected', decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  /** A posted payroll journal for the month of `date`; null when the month is still open. */
  decideCompensationChangePayrollFinanceEntries(params = {}, transaction = undefined) {
    const day = params.date instanceof Date ? params.date.toISOString().slice(0, 10) : String(params.date).slice(0, 10);
    return HRPayrollFinanceEntry.findOne({
      attributes: ['id'],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true, where: { payrollMonth: `${day.slice(0, 7)}-01` } }],
      where: { status: 'posted' },
      raw: true,
      transaction
    });
  }
  decideCompensationChangeUpdateCompensationChangeRequests2(params = {}, transaction = undefined) {
    return HRCompensationChangeRequest.update({ status: 'approved', decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  decideCompensationChangeInsertCompensationHistory(params = {}, transaction = undefined) {
    return HRCompensationHistory.create({ id: params.historyId, employeeId: params.employeeId, oldSalary: params.oldSalary, newSalary: params.newSalary, oldAllowance: params.oldAllowance, newAllowance: params.newAllowance, effectiveDate: params.date, reason: params.reason, approvedBy: params.actorId, sourceRequestId: params.id }, { transaction });
  }
  compensationHistory(params = {}, transaction = undefined) {
    return HRCompensationHistory.findAll({ attributes: ['id', ['employee_id', 'employee_id'], ['old_salary', 'old_salary'], ['new_salary', 'new_salary'], ['old_allowance', 'old_allowance'], ['new_allowance', 'new_allowance'], ['effective_date', 'effective_date'], 'reason', ['approved_by', 'approved_by'], ['source_request_id', 'source_request_id'], ['created_at', 'created_at']], where: { employeeId: params.employeeId }, order: [['effectiveDate', 'DESC'], ['createdAt', 'DESC']], raw: true, transaction });
  }
  /** Active headcount and monthly base + fixed allowance cost, optionally for one department and/or branch code. */
  async simulateRaise(params = {}, transaction = undefined) {
    const where = { status: 'active' };
    if (params.department != null) where.department = params.department;
    if (params.branchCode != null) where.branchCode = params.branchCode;
    const row = await HREmployee.findOne({
      attributes: [[fn('COUNT', col('id')), 'headcount'], [fn('COALESCE', fn('SUM', literal('"monthly_base_salary" + "monthly_fixed_allowance"')), 0), 'monthly_cost']],
      where, raw: true, transaction
    });
    return { ...row, headcount: Number(row.headcount) };
  }
  /**
   * Lines of the payroll run that stand out: more than double the employee's average gross, overtime or other
   * deduction in earlier approved runs, a non-positive net pay, or a net amount shared by more than 3 lines.
   */
  async payrollAnomalies(params = {}, transaction = undefined) {
    const lines = await HRPayrollLine.findAll({
      attributes: [['employee_id', 'employee_id'], [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'],
        [col('employee.department'), 'department'], [col('employee.branch_code'), 'branch_code'], ['gross_pay', 'gross_pay'],
        ['overtime_pay', 'overtime_pay'], ['other_deduction', 'other_deduction'], ['net_pay', 'net_pay']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { payrollRunId: params.runId }, raw: true, transaction
    });
    if (!lines.length) return [];
    const run = await HRPayrollRun.findOne({ attributes: ['payrollMonth'], where: { id: params.runId }, raw: true, transaction });
    const history = run ? await HRPayrollLine.findAll({
      attributes: ['employeeId', [fn('AVG', col('HRPayrollLine.gross_pay')), 'avg_gross'], [fn('AVG', col('HRPayrollLine.overtime_pay')), 'avg_overtime'],
        [fn('AVG', col('HRPayrollLine.other_deduction')), 'avg_deduction']],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true, where: { status: 'approved', payrollMonth: { [Op.lt]: run.payrollMonth } } }],
      where: { employeeId: { [Op.in]: [...new Set(lines.map((line) => line.employee_id))] } },
      group: [col('HRPayrollLine.employee_id')], raw: true, transaction
    }) : [];
    const averages = new Map(history.map((row) => [row.employeeId, row]));
    const netCounts = new Map();
    for (const line of lines) {
      const key = decimalSubtract(line.net_pay, '0');
      netCounts.set(key, (netCounts.get(key) ?? 0) + 1);
    }
    const double = (value) => decimalSubtract(value, `-${value}`);
    const spike = (value, average) => average != null && compareDecimals(average, '0') > 0 && compareDecimals(value, double(average)) > 0;
    const rows = [];
    for (const { net_pay: netPay, ...line } of lines) {
      const average = averages.get(line.employee_id);
      const flags = [
        spike(line.gross_pay, average?.avg_gross) && 'gross_pay_spike',
        spike(line.overtime_pay, average?.avg_overtime) && 'overtime_spike',
        spike(line.other_deduction, average?.avg_deduction) && 'deduction_spike',
        compareDecimals(netPay, '0') <= 0 && 'non_positive_net_pay',
        netCounts.get(decimalSubtract(netPay, '0')) > 3 && 'repeated_net_amount_review'
      ].filter(Boolean);
      if (!flags.length) continue;
      rows.push({
        ...line, avg_gross: average?.avg_gross ?? null, avg_overtime: average?.avg_overtime ?? null,
        avg_deduction: average?.avg_deduction ?? null, flags
      });
    }
    return rows.sort((a, b) => (a.employee_code < b.employee_code ? -1 : a.employee_code > b.employee_code ? 1 : 0));
  }
  /** Payout account fingerprints shared by more than one employee, with the employee codes; most shared first. */
  async duplicatePayoutAccounts(params = {}, transaction = undefined) {
    const accounts = await HREmployeePayoutAccount.findAll({
      attributes: ['accountFingerprint', [col('employee.employee_code'), 'employeeCode']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { accountFingerprint: { [Op.ne]: null } }, raw: true, transaction
    });
    const codesByFingerprint = new Map();
    for (const account of accounts) {
      if (!codesByFingerprint.has(account.accountFingerprint)) codesByFingerprint.set(account.accountFingerprint, []);
      codesByFingerprint.get(account.accountFingerprint).push(account.employeeCode);
    }
    return [...codesByFingerprint].filter(([, codes]) => codes.length > 1)
      .map(([fingerprint, codes]) => ({ account_fingerprint: fingerprint, employee_count: codes.length, employee_codes: codes.sort() }))
      .sort((a, b) => b.employee_count - a.employee_count);
  }
  /** Unsettled liabilities with their payroll month and outstanding amount, optionally for one run. */
  async listLiabilities(params = {}, transaction = undefined) {
    const rows = await HRPayrollLiabilitySettlement.findAll({
      attributes: [...columnAttributes(HRPayrollLiabilitySettlement), [col('run.payroll_month'), 'payroll_month']],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true }],
      where: { status: { [Op.ne]: 'settled' }, ...(params.runId == null ? {} : { payrollRunId: params.runId }) },
      order: [['dueDate', 'ASC NULLS LAST'], [col('run.payroll_month'), 'ASC']],
      raw: true,
      transaction
    });
    return rows.map((row) => ({ ...row, outstanding_amount: decimalSubtract(row.amount, row.settled_amount) }));
  }
  forecastLiabilities(params = {}, transaction = undefined) {
    return HRPayrollLiabilitySettlement.findAll({
      attributes: [['liability_type', 'liability_type'], [fn('SUM', literal('"amount" - "settled_amount"')), 'outstanding_total'],
        [fn('MIN', col('due_date')), 'next_due_date'], [fn('COUNT', col('id')), 'item_count']],
      where: { status: { [Op.ne]: 'settled' } }, group: [col('liability_type')], order: [[col('liability_type'), 'ASC']], raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, item_count: Number(row.item_count) })));
  }
  /** Records the settled amount: equal to the liability settles it, more than zero is partial. Null keeps due date/reference. */
  setLiabilitySettlement(params = {}, transaction = undefined) {
    const settled = this.numeric(params.settledAmount);
    return updateReturning(HRPayrollLiabilitySettlement, {
      settledAmount: params.settledAmount,
      ...(params.dueDate != null ? { dueDate: params.dueDate } : {}),
      ...(params.reference != null ? { reference: params.reference } : {}),
      status: literal(`CASE WHEN ${settled} = "amount" THEN 'settled' WHEN ${settled} > 0 THEN 'partial' ELSE 'open' END`)
    }, { where: { id: params.id }, transaction }, columnAliases(HRPayrollLiabilitySettlement)).then((rows) => rows[0] ?? null);
  }
  createPayrollCorrectionPayrollFinanceEntries(params = {}, transaction = undefined) {
    return HRPayrollFinanceEntry.findOne({ attributes: ['status'], where: { payrollRunId: params.runId }, raw: true, transaction });
  }
  createPayrollCorrectionInsertPayrollCorrections(params = {}, transaction = undefined) {
    return insertReturning(HRPayrollCorrection, { id: params.id, payrollRunId: params.runId, description: params.description, lines: fromJsonText(params.lines), reason: params.reason, requestedBy: params.actorId }, { transaction }, ['id', ['payrollRunId', 'payroll_run_id'], 'description', 'lines', 'reason', 'status', ['journalId', 'journal_id'], ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['decidedAt', 'decided_at'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listPayrollCorrections(params = {}, transaction = undefined) {
    return this.withRequesterAndDecider(HRPayrollCorrection, {
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true }],
      extra: [[col('run.payroll_month'), 'payroll_month']],
      where: params.runId == null ? {} : { payrollRunId: params.runId },
      order: [['createdAt', 'DESC']]
    }, transaction);
  }
  decidePayrollCorrectionPayrollCorrections(params = {}, transaction = undefined) {
    return HRPayrollCorrection.findOne({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], 'description', 'lines', 'reason', 'status', ['journal_id', 'journal_id'], ['requested_by', 'requested_by'], ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  decidePayrollCorrectionUpdatePayrollCorrections(params = {}, transaction = undefined) {
    return HRPayrollCorrection.update({ status: params.status, decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  postPayrollCorrectionPayrollCorrections(params = {}, transaction = undefined) {
    return HRPayrollCorrection.findOne({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], 'description', 'lines', 'reason', 'status', ['journal_id', 'journal_id'], ['requested_by', 'requested_by'], ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  postPayrollCorrectionPayrollRuns(params = {}, transaction = undefined) {
    return HRPayrollRun.findOne({ attributes: [['payroll_month', 'payroll_month']], where: { id: params.id }, raw: true, transaction });
  }
  postPayrollCorrectionAccountingPeriods(params = {}, transaction = undefined) {
    return AccountingPeriod.findOne({ attributes: ['id'], where: { status: 'closed', startDate: { [Op.lte]: params.date }, endDate: { [Op.gte]: params.date } }, limit: 1, raw: true, transaction });
  }
  postPayrollCorrectionAccountingAccounts(params = {}, transaction = undefined) {
    return AccountingAccount.findAll({ attributes: ['id', 'code'], where: { active: true, code: params.codes ?? [] }, raw: true, transaction });
  }
  postPayrollCorrectionInsertAccountingJournals(params = {}, transaction = undefined) {
    return AccountingJournal.create({ id: params.id, entryDate: params.date, description: params.description, sourceType: 'hr_payroll_correction', sourceId: params.sourceId, createdBy: params.actorId }, { transaction });
  }
  postPayrollCorrectionInsertAccountingJournalLines(params = {}, transaction = undefined) {
    return AccountingJournalLine.create({ id: params.id, journalId: params.journalId, accountId: params.accountId, description: params.description, debit: params.debit, credit: params.credit }, { transaction });
  }
  postPayrollCorrectionUpdatePayrollCorrections(params = {}, transaction = undefined) {
    return HRPayrollCorrection.update({ status: 'posted', journalId: params.journalId }, { where: { id: params.id }, transaction });
  }
  requestPeriodReopen(params = {}, transaction = undefined) {
    return insertReturning(HRPayrollPeriodReopenRequest, { id: params.id, payrollMonth: params.month, reason: params.reason, requestedBy: params.actorId }, { transaction }, ['id', ['payrollMonth', 'payroll_month'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['decidedAt', 'decided_at'], ['createdAt', 'created_at']]).then((rows) => rows[0] ?? null);
  }
  listPeriodReopenRequests(params = {}, transaction = undefined) {
    return this.withRequesterAndDecider(HRPayrollPeriodReopenRequest, { order: [['createdAt', 'DESC']] }, transaction);
  }
  decidePeriodReopenPayrollPeriodReopenRequests(params = {}, transaction = undefined) {
    return HRPayrollPeriodReopenRequest.findOne({ attributes: ['id', ['payroll_month', 'payroll_month'], 'reason', 'status', ['requested_by', 'requested_by'], ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  decidePeriodReopenUpdatePayrollPeriodReopenRequests(params = {}, transaction = undefined) {
    return HRPayrollPeriodReopenRequest.update({ status: params.decision, decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  decidePeriodReopenUpdatePayrollCloseChecklists(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.update({ status: 'open', lockedBy: null, lockedAt: null }, { where: { payrollMonth: params.month }, transaction });
  }
  laborCostAnalytics(params = {}, transaction = undefined) {
    return this.db.query(`WITH attendance_hours AS (
        SELECT employee_id,date_trunc('month',attendance_date)::date AS payroll_month,
          SUM(CASE WHEN check_in_at IS NOT NULL AND check_out_at IS NOT NULL THEN EXTRACT(EPOCH FROM (check_out_at-check_in_at))/3600 ELSE 0 END) AS worked_hours,
          COUNT(*) FILTER(WHERE check_in_at IS NOT NULL AND check_out_at IS NOT NULL)::int AS recorded_days,
          COUNT(*) FILTER(WHERE status='absent')::int AS absences
        FROM hr_attendance_records GROUP BY employee_id,date_trunc('month',attendance_date)::date
      )
      SELECT r.payroll_month,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,e.department,
        COALESCE(e.cost_center_code,e.department) AS cost_center_code,COUNT(DISTINCT e.id)::int AS headcount,
        SUM(l.gross_pay+l.bpjs_employer_total) AS labor_cost,SUM(l.overtime_pay) AS overtime_cost,
        SUM(l.unpaid_absence_deduction) AS absence_deduction,SUM(COALESCE(a.absences,0))::int AS absence_days,
        SUM(COALESCE(a.worked_hours,0)) AS worked_hours,
        CASE WHEN SUM(COALESCE(a.worked_hours,0))>0 THEN SUM(l.gross_pay+l.bpjs_employer_total)/SUM(a.worked_hours) ELSE NULL END AS labor_cost_per_hour
        FROM hr_payroll_runs r JOIN hr_payroll_lines l ON l.payroll_run_id=r.id JOIN hr_employees e ON e.id=l.employee_id
        LEFT JOIN attendance_hours a ON a.employee_id=e.id AND a.payroll_month=r.payroll_month
        WHERE r.status='approved' AND r.payroll_month BETWEEN :from AND :to
        GROUP BY r.payroll_month,e.branch_code,e.department,e.cost_center_code ORDER BY r.payroll_month,e.branch_code,e.department`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  /** Planned shifts per day, branch code and department with their attendance records, absences and uncovered shifts. */
  async shiftCoverage(params = {}, transaction = undefined) {
    const shifts = await HRShiftAssignment.findAll({
      attributes: ['employeeId', 'workDate', [col('employee.branch_code'), 'branchCode'], [col('employee.department'), 'department']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { workDate: { [Op.between]: [params.from, params.to] } },
      order: [['workDate', 'ASC'], [col('employee.branch_code'), 'ASC'], [col('employee.department'), 'ASC']], raw: true, transaction
    });
    if (!shifts.length) return [];
    const attendance = await HRAttendanceRecord.findAll({
      attributes: ['employeeId', 'attendanceDate', 'status'],
      where: { employeeId: { [Op.in]: [...new Set(shifts.map((shift) => shift.employeeId))] }, attendanceDate: { [Op.between]: [params.from, params.to] } },
      raw: true, transaction
    });
    const groups = new Map();
    for (const shift of shifts) {
      const key = JSON.stringify([shift.workDate, shift.branchCode, shift.department]);
      const group = groups.get(key) ?? { work_date: shift.workDate, branch_code: shift.branchCode ?? 'UNASSIGNED', department: shift.department, planned_shifts: 0, attendance_records: 0, absences: 0 };
      const records = attendance.filter((record) => record.employeeId === shift.employeeId && record.attendanceDate === shift.workDate);
      group.planned_shifts += Math.max(records.length, 1);
      group.attendance_records += records.length;
      group.absences += records.filter((record) => record.status === 'absent').length;
      groups.set(key, group);
    }
    return [...groups.values()].map((group) => ({ ...group, uncovered_shifts: Math.max(group.planned_shifts - group.attendance_records, 0) }));
  }
  /**
   * Estimated shift cost (hourly base salary x scheduled hours) per month, branch, department and cost centre,
   * against the matching workforce budget.
   */
  async shiftBudgetWarnings(params = {}, transaction = undefined) {
    const month = literal(`date_trunc('month', "HRShiftAssignment"."work_date")::date`);
    const branchCode = fn('COALESCE', col('employee.branch_code'), 'UNASSIGNED');
    const costCenter = fn('COALESCE', col('employee.cost_center_code'), col('employee.department'), 'UNASSIGNED');
    const scheduled = await HRShiftAssignment.findAll({
      attributes: [[month, 'payroll_month'], [branchCode, 'branch_code'], [col('employee.department'), 'department'], [costCenter, 'cost_center_code'],
        [fn('SUM', literal(`("employee"."monthly_base_salary" / 173.0) * GREATEST(0, EXTRACT(EPOCH FROM ("shift"."end_time" - "shift"."start_time")) / 3600
          + CASE WHEN "shift"."end_time" < "shift"."start_time" THEN 24 ELSE 0 END - "shift"."break_minutes" / 60.0)`)), 'estimated_shift_cost'],
        [fn('COUNT', col('HRShiftAssignment.id')), 'planned_shifts']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true, where: { status: 'active' } },
        { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
      ],
      where: { workDate: { [Op.between]: [params.from, params.to] } },
      group: [month, col('employee.branch_code'), col('employee.department'), col('employee.cost_center_code')],
      order: [[month, 'ASC'], [branchCode, 'ASC'], [col('employee.department'), 'ASC']], raw: true, transaction
    });
    if (!scheduled.length) return [];
    const budgets = await HRWorkforceBudget.findAll({
      attributes: ['id', 'periodStart', 'periodEnd', 'branchCode', 'department', 'costCenterCode', 'payrollBudget'],
      where: { branchCode: { [Op.in]: [...new Set(scheduled.map((row) => row.branch_code))] } }, raw: true, transaction
    });
    const rows = [];
    for (const row of scheduled) {
      const estimate = { ...row, planned_shifts: Number(row.planned_shifts) };
      const matches = budgets.filter((budget) => String(budget.periodStart) <= String(row.payroll_month) && String(budget.periodEnd) >= String(row.payroll_month)
        && budget.branchCode === row.branch_code && budget.department === row.department && budget.costCenterCode === row.cost_center_code);
      if (!matches.length) rows.push({ ...estimate, payroll_budget: null, variance: '0', over_budget: false });
      for (const budget of matches) {
        rows.push({
          ...estimate, payroll_budget: budget.payrollBudget,
          variance: row.estimated_shift_cost == null ? '0' : decimalSubtract(row.estimated_shift_cost, budget.payrollBudget),
          over_budget: row.estimated_shift_cost != null && compareDecimals(row.estimated_shift_cost, budget.payrollBudget) > 0
        });
      }
    }
    return rows;
  }
  /** Hires, terminations (both within the period) and current headcount per department. */
  async turnoverAnalytics(params = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({
      attributes: ['department', 'hireDate', 'terminationDate', 'status'], order: [['department', 'ASC']], raw: true, transaction
    });
    const day = (value) => (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
    const [from, to] = [day(params.from), day(params.to)];
    const within = (date) => date != null && day(date) >= from && day(date) <= to;
    const departments = new Map();
    for (const employee of employees) {
      const row = departments.get(employee.department) ?? { department: employee.department, hires: 0, terminations: 0, current_headcount: 0 };
      if (within(employee.hireDate)) row.hires += 1;
      if (within(employee.terminationDate)) row.terminations += 1;
      if (employee.status === 'active') row.current_headcount += 1;
      departments.set(employee.department, row);
    }
    return [...departments.values()];
  }
  /** Openings of the period with candidate and hire counts and the average days from opening to hire. */
  recruitmentAnalytics(params = {}, transaction = undefined) {
    const hired = `"candidates"."stage" = 'hired'`;
    return HRJobOpening.findAll({
      attributes: [...pickColumns(HRJobOpening, ['id', 'title', 'department', 'status', 'approved_budget', 'actual_cost', 'opening_date', 'closing_date']),
        [fn('COUNT', col('candidates.id')), 'candidates'], [literal(`COUNT("candidates"."id") FILTER (WHERE ${hired})`), 'hired'],
        [literal(`AVG(EXTRACT(EPOCH FROM ("candidates"."hired_at" - "HRJobOpening"."opening_date")) / 86400) FILTER (WHERE ${hired} AND "candidates"."hired_at" IS NOT NULL)`), 'average_days_to_fill']],
      include: [{ model: HRCandidate, as: 'candidates', attributes: [], required: false }],
      where: { openingDate: { [Op.between]: [params.from, params.to] } },
      group: [col('HRJobOpening.id')], order: [['openingDate', 'DESC']], subQuery: false, raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, candidates: Number(row.candidates), hired: Number(row.hired) })));
  }
  /** Training programs of the period with enrollments, completions and actual cost per enrolled employee. */
  trainingCostAnalytics(params = {}, transaction = undefined) {
    return HRTrainingProgram.findAll({
      attributes: [...pickColumns(HRTrainingProgram, ['id', 'title', 'start_date', 'end_date', 'budget_amount', 'actual_cost']),
        [fn('COUNT', col('enrollments.id')), 'enrollment_count'],
        [literal(`COUNT("enrollments"."id") FILTER (WHERE "enrollments"."status" = 'completed')`), 'completed_count'],
        [literal(`CASE WHEN COUNT("enrollments"."id") > 0 THEN "HRTrainingProgram"."actual_cost" / COUNT("enrollments"."id") ELSE 0 END`), 'cost_per_employee']],
      include: [{ model: HRTrainingEnrollment, as: 'enrollments', attributes: [], required: false }],
      where: { startDate: { [Op.between]: [params.from, params.to] } },
      group: [col('HRTrainingProgram.id')], order: [['startDate', 'DESC']], subQuery: false, raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, enrollment_count: Number(row.enrollment_count), completed_count: Number(row.completed_count) })));
  }
  trainingKpiImpact(params = {}, transaction = undefined) {
    return this.db.query(`SELECT p.id,p.title,COUNT(DISTINCT en.employee_id)::int AS employees,
        AVG(post.score) AS average_kpi_after,AVG(pre.score) AS average_kpi_before,
        AVG(post.score)-AVG(pre.score) AS average_score_change
        FROM hr_training_programs p JOIN hr_training_enrollments en ON en.program_id=p.id AND en.status='completed'
        LEFT JOIN LATERAL (SELECT AVG(k.score) AS score FROM hr_kpi_reviews k WHERE k.employee_id=en.employee_id AND k.status='approved'
          AND k.period_end>en.completion_date AND k.period_end<=en.completion_date+INTERVAL '180 days') post ON true
        LEFT JOIN LATERAL (SELECT AVG(k.score) AS score FROM hr_kpi_reviews k WHERE k.employee_id=en.employee_id AND k.status='approved'
          AND k.period_end BETWEEN en.completion_date-INTERVAL '180 days' AND en.completion_date) pre ON true
        WHERE en.completion_date BETWEEN :from AND :to GROUP BY p.id ORDER BY p.title`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  /** Employees with approved overtime on at least 4 days or in at least 3 months of the period, most hours first. */
  overtimePatterns(params = {}, transaction = undefined) {
    const days = fn('COUNT', col('HROvertimeRequest.id'));
    const months = literal(`COUNT(DISTINCT date_trunc('month', "HROvertimeRequest"."work_date"))`);
    return HROvertimeRequest.findAll({
      attributes: [[col('employee.id'), 'employee_id'], [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'],
        [col('employee.department'), 'department'], [fn('COALESCE', col('employee.branch_code'), 'UNASSIGNED'), 'branch_code'],
        [days, 'overtime_days'], [fn('SUM', col('HROvertimeRequest.hours')), 'overtime_hours'], [months, 'months_with_overtime'],
        [fn('AVG', col('HROvertimeRequest.hours')), 'average_hours_per_request']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { status: 'approved', workDate: { [Op.between]: [params.from, params.to] } },
      group: [col('employee.id')],
      having: { [Op.or]: [sqlWhere(days, Op.gte, 4), sqlWhere(months, Op.gte, 3)] },
      order: [[literal('"overtime_hours"'), 'DESC']], subQuery: false, raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, overtime_days: Number(row.overtime_days), months_with_overtime: Number(row.months_with_overtime) })));
  }
  forecastPayrollCost(params = {}, transaction = undefined) {
    return this.db.query(`WITH recent AS (SELECT r.payroll_month,r.employee_count,r.gross_total,r.deduction_total,r.net_total,
        COALESCE(SUM(l.bpjs_employer_total),0) AS employer_contributions
        FROM hr_payroll_runs r LEFT JOIN hr_payroll_lines l ON l.payroll_run_id=r.id WHERE r.status='approved'
        GROUP BY r.id ORDER BY r.payroll_month DESC LIMIT 3)
        SELECT COUNT(*)::int AS history_months,AVG(employee_count) AS projected_headcount,
          AVG(gross_total+employer_contributions) AS projected_labor_cost,AVG(net_total) AS projected_net_pay,
          AVG(deduction_total) AS projected_deductions,MAX(payroll_month) AS latest_period FROM recent`, { replacements: params, type: QueryTypes.SELECT, plain: true, transaction });
  }
  /** Active employee documents, tax documents and credentials expiring between today and `days` days ahead. */
  async expiringHrDocuments(params = {}, transaction = undefined) {
    const window = { [Op.between]: [literal('CURRENT_DATE'), literal(`CURRENT_DATE + (${sequelize.escape(Number(params.days))} * INTERVAL '1 day')`)] };
    const employeeColumns = [[col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name']];
    const include = [{ model: HREmployee, as: 'employee', attributes: [], required: true }];
    const sources = [
      ['employee_document', HREmployeeDocument, 'title', 'expiry_date', 'expiryDate'],
      ['tax_document', HREmployeeTaxDocument, 'document_type', 'expires_at', 'expiresAt'],
      ['credential', HREmployeeCredential, 'credential_name', 'expires_at', 'expiresAt']
    ];
    const rows = [];
    for (const [source, model, nameColumn, expiryColumn, expiryAttribute] of sources) {
      const found = await model.findAll({
        attributes: ['id', ['employee_id', 'employee_id'], ...employeeColumns, [nameColumn, 'name'], [expiryColumn, 'expires_at']],
        include, where: { status: 'active', [expiryAttribute]: window }, raw: true, transaction
      });
      rows.push(...found.map((row) => ({ source, ...row })));
    }
    return rows.sort((a, b) => String(a.expires_at).localeCompare(String(b.expires_at)));
  }
  /** Expense claims of the period per month, branch, cost centre and category; newest month and largest total first. */
  expenseAnalytics(params = {}, transaction = undefined) {
    const period = literal(`date_trunc('month', "HRExpenseClaim"."expense_date")::date`);
    return HRExpenseClaim.findAll({
      attributes: [[period, 'period'], [fn('COALESCE', col('HRExpenseClaim.branch_code'), col('employee.branch_code'), 'UNASSIGNED'), 'branch_code'],
        [fn('COALESCE', col('HRExpenseClaim.cost_center_code'), col('employee.cost_center_code'), col('employee.department')), 'cost_center_code'],
        'category', [fn('COUNT', col('HRExpenseClaim.id')), 'claim_count'], [fn('SUM', col('HRExpenseClaim.amount')), 'total_amount'],
        [literal(`COUNT(*) FILTER (WHERE "HRExpenseClaim"."status" = 'paid')`), 'paid_count']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { expenseDate: { [Op.between]: [params.from, params.to] } },
      group: [period, col('HRExpenseClaim.branch_code'), col('employee.branch_code'), col('HRExpenseClaim.cost_center_code'),
        col('employee.cost_center_code'), col('employee.department'), col('HRExpenseClaim.category')],
      order: [[period, 'DESC'], [literal('"total_amount"'), 'DESC']], raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, claim_count: Number(row.claim_count), paid_count: Number(row.paid_count) })));
  }
  setRecruitmentBudget(params = {}, transaction = undefined) {
    return updateReturning(HRJobOpening, { approvedBudget: params.approvedBudget, actualCost: params.actualCost }, { where: { id: params.openingId }, transaction }, ['id', 'title', 'department', ['employmentType', 'employment_type'], 'description', 'status', ['openingDate', 'opening_date'], ['closingDate', 'closing_date'], ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at'], ['approvedBudget', 'approved_budget'], ['actualCost', 'actual_cost']]).then((rows) => rows[0] ?? null);
  }
  setTrainingCost(params = {}, transaction = undefined) {
    return updateReturning(HRTrainingProgram, { budgetAmount: params.budgetAmount, actualCost: params.actualCost }, { where: { id: params.programId }, transaction }, ['id', 'title', 'description', 'provider', ['startDate', 'start_date'], ['endDate', 'end_date'], 'mandatory', 'active', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at'], ['budgetAmount', 'budget_amount'], ['actualCost', 'actual_cost']]).then((rows) => rows[0] ?? null);
  }
  listExpensePolicies(params = {}, transaction = undefined) {
    return HRExpensePolicy.findAll({ attributes: ['id', 'category', 'department', ['job_title', 'job_title'], ['max_amount', 'max_amount'], ['monthly_limit', 'monthly_limit'], ['requires_receipt', 'requires_receipt'], ['effective_from', 'effective_from'], ['effective_to', 'effective_to'], ['expense_account_code', 'expense_account_code'], 'active', ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], order: [['active', 'DESC'], ['category', 'ASC'], ['department', 'ASC'], ['jobTitle', 'ASC'], ['effectiveFrom', 'DESC']], raw: true, transaction });
  }
  saveExpensePolicy(params = {}, transaction = undefined) {
    return insertReturning(HRExpensePolicy, { id: params.id, category: params.category, department: params.department, jobTitle: params.jobTitle, maxAmount: params.maxAmount, monthlyLimit: params.monthlyLimit, requiresReceipt: params.requiresReceipt, effectiveFrom: params.effectiveFrom, effectiveTo: params.effectiveTo, expenseAccountCode: params.expenseAccountCode, createdBy: params.actorId }, { transaction }, ['id', 'category', 'department', ['jobTitle', 'job_title'], ['maxAmount', 'max_amount'], ['monthlyLimit', 'monthly_limit'], ['requiresReceipt', 'requires_receipt'], ['effectiveFrom', 'effective_from'], ['effectiveTo', 'effective_to'], ['expenseAccountCode', 'expense_account_code'], 'active', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listExpenseApprovalTiers(params = {}, transaction = undefined) {
    return HRExpenseApprovalTier.findAll({ attributes: ['id', ['min_amount', 'min_amount'], ['max_amount', 'max_amount'], ['approver_role', 'approver_role'], 'step', 'active', ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { active: true }, order: [['minAmount', 'ASC'], ['step', 'ASC']], raw: true, transaction });
  }
  saveExpenseApprovalTier(params = {}, transaction = undefined) {
    return insertReturning(HRExpenseApprovalTier, { id: params.id, minAmount: params.minAmount, maxAmount: params.maxAmount, approverRole: params.approverRole, step: params.step }, { transaction }, ['id', ['minAmount', 'min_amount'], ['maxAmount', 'max_amount'], ['approverRole', 'approver_role'], 'step', 'active', ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  createTravelAdvanceEmployees(params = {}, transaction = undefined) {
    return HREmployee.findOne({ attributes: ['id', ['job_title', 'job_title']], where: { id: params.employeeId }, raw: true, transaction });
  }
  /** The travel policy in force on the start date; a policy for the job title or region wins over a general one. */
  createTravelAdvanceTravelPolicies(params = {}, transaction = undefined) {
    return HRTravelPolicy.findOne({
      attributes: columnAttributes(HRTravelPolicy),
      where: {
        active: true,
        effectiveFrom: { [Op.lte]: params.startDate },
        [Op.and]: [
          { [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: params.startDate } }] },
          { [Op.or]: [{ roleCode: null }, { roleCode: params.jobTitle ?? null }] },
          { [Op.or]: [{ destinationRegion: null }, { destinationRegion: params.destination ?? null }] }
        ]
      },
      order: [['roleCode', 'ASC NULLS LAST'], ['destinationRegion', 'ASC NULLS LAST']],
      raw: true,
      transaction
    });
  }
  createTravelAdvanceInsertTravelAdvances(params = {}, transaction = undefined) {
    return insertReturning(HRTravelAdvance, { id: params.id, employeeId: params.employeeId, purpose: params.purpose, destination: params.destination, startDate: params.startDate, endDate: params.endDate, amount: params.amount, createdBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], 'purpose', 'destination', ['startDate', 'start_date'], ['endDate', 'end_date'], 'amount', ['accountedAmount', 'accounted_amount'], ['returnedAmount', 'returned_amount'], 'status', ['approvedBy', 'approved_by'], ['paidAt', 'paid_at'], 'notes', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  /** Moves an advance from one status to the next; never by its creator. Approval and payment are stamped. */
  decideTravelAdvance(params = {}, transaction = undefined) {
    return updateReturning(HRTravelAdvance, {
      status: params.to,
      ...(params.to === 'approved' ? { approvedBy: params.actorId } : {}),
      ...(params.to === 'paid' ? { paidAt: fn('now') } : {})
    }, {
      where: { id: params.id, status: params.from, [Op.and]: [isDistinctFrom('createdBy', params.actorId, Op)] }, transaction
    }, columnAliases(HRTravelAdvance)).then((rows) => rows[0] ?? null);
  }
  /** Accounts for a paid advance; it settles once accounted plus returned reach the advance, and may not exceed it. */
  settleTravelAdvance(params = {}, transaction = undefined) {
    const total = `(${this.numeric(params.accountedAmount)} + ${this.numeric(params.returnedAmount)})`;
    return updateReturning(HRTravelAdvance, {
      accountedAmount: params.accountedAmount, returnedAmount: params.returnedAmount, notes: params.notes,
      status: literal(`CASE WHEN ${total} >= "amount" THEN 'settled' ELSE 'accounting' END`)
    }, {
      where: { id: params.id, status: ['paid', 'accounting'], [Op.and]: [Sequelize.where(col('amount'), { [Op.gte]: literal(total) })] },
      transaction
    }, columnAliases(HRTravelAdvance)).then((rows) => rows[0] ?? null);
  }
  createEmployeeLoan(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeLoan, { id: params.id, employeeId: params.employeeId, principal: params.principal, balance: params.principal, installmentAmount: params.installmentAmount, startMonth: params.startMonth, reason: params.reason, createdBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], 'principal', 'balance', ['installmentAmount', 'installment_amount'], ['startMonth', 'start_month'], 'status', ['approvedBy', 'approved_by'], ['createdBy', 'created_by'], 'reason', ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  decideEmployeeLoan(params = {}, transaction = undefined) {
    return updateReturning(HREmployeeLoan, { status: params.status, approvedBy: params.actorId }, { where: { id: params.id, status: 'pending', [Op.and]: [isDistinctFrom('createdBy', params.actorId, Op)] }, transaction }, ['id', ['employeeId', 'employee_id'], 'principal', 'balance', ['installmentAmount', 'installment_amount'], ['startMonth', 'start_month'], 'status', ['approvedBy', 'approved_by'], ['createdBy', 'created_by'], 'reason', ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listBenefitPlans(params = {}, transaction = undefined) {
    return HRBenefitPlan.findAll({ attributes: ['id', 'code', 'name', 'category', 'eligibility', ['employer_cost', 'employer_cost'], ['employee_cost', 'employee_cost'], 'active', ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], order: [['active', 'DESC'], ['name', 'ASC']], raw: true, transaction });
  }
  createBenefitPlan(params = {}, transaction = undefined) {
    return insertReturning(HRBenefitPlan, { id: params.id, code: params.code, name: params.name, category: params.category, eligibility: fromJsonText(params.eligibility), employerCost: params.employerCost, employeeCost: params.employeeCost, createdBy: params.actorId }, { transaction }, ['id', 'code', 'name', 'category', 'eligibility', ['employerCost', 'employer_cost'], ['employeeCost', 'employee_cost'], 'active', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listEmployeeBenefits(params = {}, transaction = undefined) {
    return HREmployeeBenefit.findAll({
      attributes: [...columnAttributes(HREmployeeBenefit), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'],
        [col('plan.code'), 'plan_code'], [col('plan.name'), 'plan_name'], [col('plan.category'), 'category'],
        [col('plan.employer_cost'), 'employer_cost'], [col('plan.employee_cost'), 'employee_cost']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true },
        { model: HRBenefitPlan, as: 'plan', attributes: [], required: true }
      ],
      order: [['status', 'ASC'], [col('employee.employee_code'), 'ASC']],
      raw: true,
      transaction
    });
  }
  enrollEmployeeBenefit(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeBenefit, { id: params.id, employeeId: params.employeeId, benefitPlanId: params.benefitPlanId, dependentCount: params.dependentCount, effectiveFrom: params.effectiveFrom, metadata: fromJsonText(params.metadata), createdBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['benefitPlanId', 'benefit_plan_id'], ['dependentCount', 'dependent_count'], ['effectiveFrom', 'effective_from'], ['effectiveTo', 'effective_to'], 'status', 'metadata', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  /** Monthly employer + employee cost of the plan's benefits active in the period, as `{ total }`. */
  createBenefitInvoiceEmployeeBenefits(params = {}, transaction = undefined) {
    return HREmployeeBenefit.findOne({
      attributes: [[fn('COALESCE', fn('SUM', literal('"plan"."employer_cost" + "plan"."employee_cost"')), 0), 'total']],
      include: [{ model: HRBenefitPlan, as: 'plan', attributes: [], required: true }],
      where: {
        benefitPlanId: params.planId, status: 'active', effectiveFrom: { [Op.lte]: params.periodEnd },
        [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: params.periodStart } }]
      },
      raw: true, transaction
    });
  }
  createBenefitInvoiceInsertBenefitInvoices(params = {}, transaction = undefined) {
    return insertReturning(HRBenefitInvoice, { id: params.id, benefitPlanId: params.planId, periodStart: params.periodStart, periodEnd: params.periodEnd, vendorReference: params.reference, expectedAmount: params.expectedAmount, billedAmount: params.billedAmount, status: params.status, createdBy: params.actorId }, { transaction }, ['id', ['benefitPlanId', 'benefit_plan_id'], ['periodStart', 'period_start'], ['periodEnd', 'period_end'], ['vendorReference', 'vendor_reference'], ['expectedAmount', 'expected_amount'], ['billedAmount', 'billed_amount'], 'status', 'paid', ['paidReference', 'paid_reference'], ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listBenefitInvoices(params = {}, transaction = undefined) {
    return HRBenefitInvoice.findAll({
      attributes: [...columnAttributes(HRBenefitInvoice), [col('plan.code'), 'plan_code'], [col('plan.name'), 'plan_name']],
      include: [{ model: HRBenefitPlan, as: 'plan', attributes: [], required: true }],
      order: [['periodStart', 'DESC']],
      raw: true,
      transaction
    });
  }
  markBenefitInvoicePaid(params = {}, transaction = undefined) {
    return updateReturning(HRBenefitInvoice, { paid: true, paidReference: params.reference }, { where: { id: params.id, status: 'matched' }, transaction }, ['id', ['benefitPlanId', 'benefit_plan_id'], ['periodStart', 'period_start'], ['periodEnd', 'period_end'], ['vendorReference', 'vendor_reference'], ['expectedAmount', 'expected_amount'], ['billedAmount', 'billed_amount'], 'status', 'paid', ['paidReference', 'paid_reference'], ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listTaxDocuments(params = {}, transaction = undefined) {
    return this.withEmployee(HREmployeeTaxDocument, {
      where: params.employeeId == null ? {} : { employeeId: params.employeeId }, order: [['expiresAt', 'ASC NULLS LAST']]
    }, transaction);
  }
  createTaxDocument(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeTaxDocument, { id: params.id, employeeId: params.employeeId, documentType: params.documentType, documentNumber: params.documentNumber, documentDate: params.documentDate, expiresAt: params.expiresAt, storageKey: params.storageKey, uploadedBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['documentType', 'document_type'], ['documentNumber', 'document_number'], ['documentDate', 'document_date'], ['expiresAt', 'expires_at'], ['storageKey', 'storage_key'], 'status', ['uploadedBy', 'uploaded_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listTravelPolicies(params = {}, transaction = undefined) {
    return HRTravelPolicy.findAll({ attributes: ['id', ['role_code', 'role_code'], ['destination_region', 'destination_region'], ['daily_limit', 'daily_limit'], ['requires_receipts', 'requires_receipts'], 'active', ['effective_from', 'effective_from'], ['effective_to', 'effective_to'], ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], order: [['active', 'DESC'], ['effectiveFrom', 'DESC']], raw: true, transaction });
  }
  saveTravelPolicy(params = {}, transaction = undefined) {
    return insertReturning(HRTravelPolicy, { id: params.id, roleCode: params.roleCode, destinationRegion: params.destinationRegion, dailyLimit: params.dailyLimit, requiresReceipts: params.requiresReceipts, effectiveFrom: params.effectiveFrom, effectiveTo: params.effectiveTo, createdBy: params.actorId }, { transaction }, ['id', ['roleCode', 'role_code'], ['destinationRegion', 'destination_region'], ['dailyLimit', 'daily_limit'], ['requiresReceipts', 'requires_receipts'], 'active', ['effectiveFrom', 'effective_from'], ['effectiveTo', 'effective_to'], ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  listCompensationChanges(status = 'all') {
    return this.withEmployee(HRCompensationChangeRequest, { where: status === 'all' ? {} : { status }, order: [['createdAt', 'DESC']], department: true });
  }
  listTravelAdvances(status = 'all') {
    return this.withEmployee(HRTravelAdvance, { where: status === 'all' ? {} : { status }, order: [['startDate', 'DESC']], department: true });
  }
  listEmployeeLoans(status = 'all') {
    return this.withEmployee(HREmployeeLoan, { where: status === 'all' ? {} : { status }, order: [['createdAt', 'DESC']], department: true });
  }
  /** `SELECT t.*, e.employee_code, e.full_name[, e.department]` for tables owned by an employee. */
  withEmployee(model, { where = {}, order, department = false } = {}, transaction = undefined) {
    return model.findAll({
      attributes: [...columnAttributes(model), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'],
        ...(department ? [[col('employee.department'), 'department']] : [])],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where,
      order,
      raw: true,
      transaction
    });
  }
  /** Requester and decider names (users) next to every column of the model. */
  withRequesterAndDecider(model, { where = {}, include = [], extra = [], order } = {}, transaction = undefined) {
    return model.findAll({
      attributes: [...columnAttributes(model), ...extra, [col('requester.name'), 'requester_name'], [col('decider.name'), 'decider_name']],
      include: [
        ...include,
        { model: User, as: 'requester', attributes: [], required: false },
        { model: User, as: 'decider', attributes: [], required: false }
      ],
      where,
      order,
      raw: true,
      transaction
    });
  }
  /** `CAST(value AS numeric)` with the value escaped, for comparisons against numeric columns. */
  numeric(value) {
    return `CAST(${sequelize.escape(String(value))} AS numeric)`;
  }
}
