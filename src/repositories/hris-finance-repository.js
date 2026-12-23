import { Op, fn, col, literal, cast } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HRFinanceSetting, AccountingPeriod, AccountingJournal, AccountingJournalLine, HRPayrollFinanceEntry, HRPayrollRun, HRPayrollLine, HRPayrollBankReconciliation, HRPayrollBankReconciliationLine, HRPayrollPaymentStatus, HRPayrollPaymentEvent, HRPayrollCloseChecklist, HRPayrollFinanceAudit, HRWorkforceBudget, AccountingAccount, HREmployee, HRPayrollLiabilitySettlement } from '../config/models.js';
import { insertReturning, updateReturning, fromJsonText, upsertReturning, columnAliases, columnAttributes, decimalSubtract } from './model-rows.js';
/**
 * SQL of hris-finance-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class HrisFinanceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Lines of the run joined with the run and the employee (`r.*, l.*`: line columns win over run columns of the same name). */
  async json(params = {}, transaction = undefined) {
    const run = await HRPayrollRun.findOne({ attributes: columnAttributes(HRPayrollRun), where: { id: params.runId }, raw: true, transaction });
    if (!run) return [];
    const lines = await HRPayrollLine.findAll({
      attributes: [...columnAttributes(HRPayrollLine), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'],
        [col('employee.department'), 'department'], [col('employee.branch_code'), 'branch_code'], [col('employee.cost_center_code'), 'cost_center_code']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { payrollRunId: params.runId }, order: [[col('employee.employee_code'), 'ASC']], raw: true, transaction
    });
    return lines.map((line) => ({ ...run, ...line }));
  }
  setting(params = {}, transaction = undefined) {
    return HRFinanceSetting.findOne({ attributes: [['component_accounts', 'component_accounts'], ['allocation_rules', 'allocation_rules']], where: { id: 'default' }, raw: true, transaction });
  }
  add(params = {}, transaction = undefined) {
    return HRPayrollFinanceAudit.create({ id: params.id, payrollRunId: params.runId, actorId: params.actorId, action: params.action, reason: params.reason, snapshot: fromJsonText(params.snapshot) }, { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  getSettings(params = {}, transaction = undefined) {
    return HRFinanceSetting.findOne({ attributes: [['component_accounts', 'component_accounts'], ['allocation_rules', 'allocation_rules'], ['updated_by', 'updated_by'], ['updated_at', 'updated_at']], where: { id: 'default' }, raw: true, transaction });
  }
  saveSettings(params = {}, transaction = undefined) {
    return upsertReturning(HRFinanceSetting, { id: 'default', componentAccounts: fromJsonText(params.accounts), allocationRules: fromJsonText(params.rules), updatedBy: params.actorId }, ['id'], ['componentAccounts', 'allocationRules', 'updatedBy'], { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  postPayrollFinanceEntries(params = {}, transaction = undefined) {
    return HRPayrollFinanceEntry.findOne({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], ['journal_id', 'journal_id'], 'status', 'preview', ['approved_by', 'approved_by'], ['approved_at', 'approved_at'], ['reversal_journal_id', 'reversal_journal_id'], ['reversal_reason', 'reversal_reason'], ['reversed_by', 'reversed_by'], ['reversed_at', 'reversed_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollRunId: params.runId }, lock: true, raw: true, transaction });
  }
  postAccountingAccounts(params = {}, transaction = undefined) {
    return AccountingAccount.findAll({ attributes: ['id', 'code'], where: { active: true, code: params.codes ?? [] }, raw: true, transaction });
  }
  postAccountingPeriods(params = {}, transaction = undefined) {
    return AccountingPeriod.findOne({ attributes: ['id'], where: { status: 'closed', startDate: { [Op.lte]: params.date }, endDate: { [Op.gte]: params.date } }, limit: 1, raw: true, transaction });
  }
  postInsertAccountingJournals(params = {}, transaction = undefined) {
    return AccountingJournal.create({ id: params.id, entryDate: params.date, description: params.description, sourceType: 'hr_payroll', sourceId: params.sourceId, createdBy: params.actorId }, { transaction });
  }
  postInsertAccountingJournalLines(params = {}, transaction = undefined) {
    return AccountingJournalLine.create({ id: params.id, journalId: params.journalId, accountId: params.accountId, description: params.description, debit: params.debit, credit: params.credit }, { transaction });
  }
  /** Posts (or re-posts) the payroll journal of a run, clearing an earlier reversal. Resolves to `[[], { rowCount: 1 }]`. */
  async postInsertPayrollFinanceEntries(params = {}, transaction = undefined) {
    await upsertReturning(HRPayrollFinanceEntry, {
      id: params.id, payrollRunId: params.runId, journalId: params.journalId, status: 'posted', preview: fromJsonText(params.preview),
      approvedBy: params.actorId, approvedAt: fn('now'), reversalJournalId: null, reversalReason: null
    }, ['payrollRunId'], ['journalId', 'status', 'preview', 'approvedBy', 'approvedAt', 'reversalJournalId', 'reversalReason'], { transaction });
    return [[], { rowCount: 1 }];
  }
  /** Totals of the run's withholdings and contributions, as one row. */
  postPayrollLines(params = {}, transaction = undefined) {
    return HRPayrollLine.findOne({
      attributes: [[fn('SUM', col('pph21')), 'pph21'], [fn('SUM', literal('"bpjs_health_employee" + "bpjs_jht_employee" + "bpjs_jp_employee"')), 'bpjs_employee'],
        [fn('SUM', col('bpjs_employer_total')), 'bpjs_employer'], [fn('SUM', col('other_deduction')), 'other_deduction']],
      where: { payrollRunId: params.runId }, raw: true, transaction
    });
  }
  /** Opens one liability per run and type; an existing one is kept. Resolves to `[[], { rowCount }]`. */
  async postInsertPayrollLiabilitySettlements(params = {}, transaction = undefined) {
    const [, created] = await HRPayrollLiabilitySettlement.findOrCreate({
      where: { payrollRunId: params.runId, liabilityType: params.liabilityType },
      defaults: { id: params.id, amount: params.amount },
      transaction
    });
    return [[], { rowCount: created ? 1 : 0 }];
  }
  reversePayrollFinanceEntries(params = {}, transaction = undefined) {
    return HRPayrollFinanceEntry.findOne({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], ['journal_id', 'journal_id'], 'status', 'preview', ['approved_by', 'approved_by'], ['approved_at', 'approved_at'], ['reversal_journal_id', 'reversal_journal_id'], ['reversal_reason', 'reversal_reason'], ['reversed_by', 'reversed_by'], ['reversed_at', 'reversed_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollRunId: params.runId }, lock: true, raw: true, transaction });
  }
  reverseAccountingJournalLines(params = {}, transaction = undefined) {
    return AccountingJournalLine.findAll({ attributes: ['id', ['journal_id', 'journal_id'], ['account_id', 'account_id'], 'description', 'debit', 'credit', ['created_at', 'created_at'], ['updated_at', 'updated_at'], ['currency_debit', 'currency_debit'], ['currency_credit', 'currency_credit'], ['revaluation_currency', 'revaluation_currency']], where: { journalId: params.journalId }, raw: true, transaction });
  }
  periodAccountingPeriods(params = {}, transaction = undefined) {
    return AccountingPeriod.findOne({ attributes: ['id'], where: { status: 'closed', startDate: { [Op.lte]: params.date }, endDate: { [Op.gte]: params.date } }, limit: 1, raw: true, transaction });
  }
  periodInsertAccountingJournals(params = {}, transaction = undefined) {
    return AccountingJournal.create({ id: params.id, entryDate: params.date, description: params.description, sourceType: 'hr_payroll_reversal', sourceId: params.sourceId, createdBy: params.actorId }, { transaction });
  }
  periodInsertAccountingJournalLines(params = {}, transaction = undefined) {
    return AccountingJournalLine.create({ id: params.id, journalId: params.journalId, accountId: params.accountId, description: params.description, debit: params.debit, credit: params.credit }, { transaction });
  }
  periodUpdatePayrollFinanceEntries(params = {}, transaction = undefined) {
    return HRPayrollFinanceEntry.update({ status: 'reversed', reversalJournalId: params.reversalId, reversalReason: params.reason, reversedBy: params.actorId, reversedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  reconcilePayrollRuns(params = {}, transaction = undefined) {
    return HRPayrollRun.findOne({ attributes: [['net_total', 'net_total'], 'status'], where: { id: params.runId }, raw: true, transaction });
  }
  reconcileInsertPayrollBankReconciliations(params = {}, transaction = undefined) {
    return insertReturning(HRPayrollBankReconciliation, { id: params.id, payrollRunId: params.runId, reference: params.reference, statementTotal: params.statementTotal, matchedTotal: params.matchedTotal, status: params.status, createdBy: params.actorId }, { transaction }, ['id', ['payrollRunId', 'payroll_run_id'], 'reference', ['statementTotal', 'statement_total'], ['matchedTotal', 'matched_total'], 'status', 'note', ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  reconcileBankLinesPayrollLines(params = {}, transaction = undefined) {
    return HRPayrollLine.findAll({ attributes: [['employee_id', 'employee_id'], ['net_pay', 'net_pay']], where: { payrollRunId: params.runId }, raw: true, transaction });
  }
  reconcileBankLinesInsertPayrollBankReconciliations(params = {}, transaction = undefined) {
    return HRPayrollBankReconciliation.create({ id: params.id, payrollRunId: params.runId, statementTotal: params.statementTotal, matchedTotal: params.matchedTotal, status: params.status, createdBy: params.actorId }, { transaction });
  }
  reconcileBankLinesInsertPayrollBankReconciliationLines(params = {}, transaction = undefined) {
    return HRPayrollBankReconciliationLine.create({ id: params.id, reconciliationId: params.reconciliationId, employeeId: params.employeeId, expectedAmount: params.expectedAmount, statementAmount: params.statementAmount, reference: params.reference, status: params.status }, { transaction });
  }
  listBankReconciliationLines(params = {}, transaction = undefined) {
    return HRPayrollBankReconciliationLine.findAll({
      attributes: [...columnAttributes(HRPayrollBankReconciliationLine), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { reconciliationId: params.reconciliationId },
      order: [[col('employee.employee_code'), 'ASC']],
      raw: true,
      transaction
    });
  }
  setPaymentPayrollPaymentStatus(params = {}, transaction = undefined) {
    return HRPayrollPaymentStatus.findOne({ attributes: ['status'], where: { payrollRunId: params.runId, employeeId: params.employeeId }, lock: true, raw: true, transaction });
  }
  /** Payment status of one employee in a run; marking it paid stamps the time, any other status clears it. */
  setPaymentInsertPayrollPaymentStatus(params = {}, transaction = undefined) {
    return upsertReturning(HRPayrollPaymentStatus, {
      payrollRunId: params.runId, employeeId: params.employeeId, status: params.status, reference: params.reference, note: params.note,
      updatedBy: params.actorId, paidAt: params.status === 'paid' ? fn('now') : null
    }, ['payrollRunId', 'employeeId'], ['status', 'reference', 'note', 'updatedBy', 'paidAt'], { transaction },
    columnAliases(HRPayrollPaymentStatus)).then((rows) => rows[0] ?? null);
  }
  setPaymentInsertPayrollPaymentEvents(params = {}, transaction = undefined) {
    return HRPayrollPaymentEvent.create({ id: params.id, payrollRunId: params.runId, employeeId: params.employeeId, previousStatus: params.previousStatus, status: params.status, reference: params.reference, note: params.note, changedBy: params.actorId }, { transaction });
  }
  getAudit(params = {}, transaction = undefined) {
    return HRPayrollFinanceAudit.findAll({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], ['actor_id', 'actor_id'], 'action', 'reason', 'snapshot', ['created_at', 'created_at']], where: { payrollRunId: params.runId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  journalReconciliationPayrollFinanceEntries(params = {}, transaction = undefined) {
    return HRPayrollFinanceEntry.findOne({
      attributes: [['journal_id', 'journal_id'], 'preview', [col('run.payroll_month'), 'payroll_month']],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true }],
      where: { payrollRunId: params.runId, status: 'posted' },
      raw: true,
      transaction
    });
  }
  journalReconciliationAccountingJournalLines(params = {}, transaction = undefined) {
    return AccountingJournalLine.findAll({
      attributes: [[col('account.code'), 'account_code'], [fn('SUM', col('AccountingJournalLine.debit')), 'debit'], [fn('SUM', col('AccountingJournalLine.credit')), 'credit']],
      include: [{ model: AccountingAccount, as: 'account', attributes: [], required: true }],
      where: { journalId: params.journalId }, group: [col('account.code')], order: [[col('account.code'), 'ASC']], raw: true, transaction
    });
  }
  closePackagePayrollRuns(params = {}, transaction = undefined) {
    return HRPayrollRun.findOne({ attributes: ['id', ['payroll_month', 'payroll_month'], 'status', ['rules_snapshot', 'rules_snapshot'], ['employee_count', 'employee_count'], ['gross_total', 'gross_total'], ['deduction_total', 'deduction_total'], ['net_total', 'net_total'], ['prepared_by', 'prepared_by'], ['approved_by', 'approved_by'], ['approved_at', 'approved_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.runId }, raw: true, transaction });
  }
  async closePackagePayrollLiabilitySettlements(params = {}, transaction = undefined) {
    const rows = await HRPayrollLiabilitySettlement.findAll({
      attributes: [...columnAttributes(HRPayrollLiabilitySettlement), [col('run.payroll_month'), 'payroll_month']],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true }],
      where: { payrollRunId: params.runId },
      order: [['liabilityType', 'ASC']],
      raw: true,
      transaction
    });
    return rows.map((row) => ({ ...row, outstanding_amount: decimalSubtract(row.amount, row.settled_amount) }));
  }
  closePackagePayrollCloseChecklists(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.findOne({ attributes: ['id', ['payroll_month', 'payroll_month'], 'tasks', 'status', ['locked_by', 'locked_by'], ['locked_at', 'locked_at'], ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollMonth: params.month }, raw: true, transaction });
  }
  /** Net pay per employee of the run with its payment status (pending when none was recorded). */
  async getPayments(params = {}, transaction = undefined) {
    const lines = await HRPayrollLine.findAll({
      attributes: [['employee_id', 'employee_id'], [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'], ['net_pay', 'net_pay']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { payrollRunId: params.runId }, order: [[col('employee.employee_code'), 'ASC']], raw: true, transaction
    });
    const statuses = new Map((await HRPayrollPaymentStatus.findAll({
      attributes: ['employeeId', 'status', 'reference', 'paidAt', 'note'], where: { payrollRunId: params.runId }, raw: true, transaction
    })).map((row) => [row.employeeId, row]));
    return lines.map((line) => {
      const payment = statuses.get(line.employee_id);
      return { ...line, status: payment?.status ?? 'pending', reference: payment?.reference ?? null, paid_at: payment?.paidAt ?? null, note: payment?.note ?? null };
    });
  }
  listReconciliations(params = {}, transaction = undefined) {
    return HRPayrollBankReconciliation.findAll({ attributes: ['id', ['payroll_run_id', 'payroll_run_id'], 'reference', ['statement_total', 'statement_total'], ['matched_total', 'matched_total'], 'status', 'note', ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollRunId: params.runId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  /** Approved runs of the period with their employer contributions. */
  comparePeriods(params = {}, transaction = undefined) {
    return HRPayrollRun.findAll({
      attributes: [['payroll_month', 'payroll_month'], ['employee_count', 'employee_count'], ['gross_total', 'gross_total'], ['deduction_total', 'deduction_total'],
        ['net_total', 'net_total'], [fn('COALESCE', fn('SUM', col('lines.bpjs_employer_total')), 0), 'employer_contribution_total']],
      include: [{ model: HRPayrollLine, as: 'lines', attributes: [], required: false }],
      where: { status: 'approved', payrollMonth: { [Op.between]: [params.from, params.to] } },
      group: [col('HRPayrollRun.id')], order: [['payrollMonth', 'ASC']], subQuery: false, raw: true, transaction
    });
  }
  /** Approved labour cost per month, branch, department and cost centre. */
  getBudgetActuals(params = {}, transaction = undefined) {
    return HRPayrollLine.findAll({
      attributes: [[col('run.payroll_month'), 'payroll_month'], [fn('COALESCE', col('employee.branch_code'), 'UNASSIGNED'), 'branch_code'],
        [col('employee.department'), 'department'], [fn('COALESCE', col('employee.cost_center_code'), col('employee.department'), 'UNASSIGNED'), 'cost_center_code'],
        [cast(fn('COUNT', fn('DISTINCT', col('employee.id'))), 'integer'), 'headcount'],
        [fn('SUM', literal('"HRPayrollLine"."gross_pay" + "HRPayrollLine"."bpjs_employer_total"')), 'labor_cost'],
        [fn('SUM', col('HRPayrollLine.overtime_pay')), 'overtime_cost'], [fn('SUM', col('HRPayrollLine.bpjs_employer_total')), 'employer_contribution']],
      include: [
        { model: HRPayrollRun, as: 'run', attributes: [], required: true, where: { status: 'approved', payrollMonth: { [Op.between]: [params.from, params.to] } } },
        { model: HREmployee, as: 'employee', attributes: [], required: true }
      ],
      group: [col('run.payroll_month'), col('employee.branch_code'), col('employee.department'), col('employee.cost_center_code')],
      order: [[col('run.payroll_month'), 'ASC'], [col('employee.branch_code'), 'ASC'], [col('employee.department'), 'ASC']], raw: true, transaction
    });
  }
  listBudgets(params = {}, transaction = undefined) {
    return HRWorkforceBudget.findAll({ attributes: ['id', ['period_start', 'period_start'], ['period_end', 'period_end'], ['branch_code', 'branch_code'], 'department', ['cost_center_code', 'cost_center_code'], ['payroll_budget', 'payroll_budget'], ['headcount_budget', 'headcount_budget'], ['training_budget', 'training_budget'], ['recruitment_budget', 'recruitment_budget'], 'approved', ['approved_by', 'approved_by'], ['approved_at', 'approved_at'], ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { periodStart: { [Op.lte]: params.to }, periodEnd: { [Op.gte]: params.from } }, order: [['periodStart', 'ASC'], ['branchCode', 'ASC'], ['department', 'ASC']], raw: true, transaction });
  }
  /**
   * Creates the budget, or updates an existing unapproved budget for the same period start, branch, department and
   * cost centre. Resolves to the row (column-named keys), or null when the existing budget is already approved.
   */
  async saveBudget(params = {}, transaction = undefined) {
    const key = { periodStart: params.periodStart, branchCode: params.branchCode, department: params.department, costCenterCode: params.costCenterCode };
    const values = {
      periodEnd: params.periodEnd, payrollBudget: params.payrollBudget, headcountBudget: params.headcountBudget, trainingBudget: params.trainingBudget,
      recruitmentBudget: params.recruitmentBudget
    };
    const read = () => HRWorkforceBudget.findOne({ attributes: columnAttributes(HRWorkforceBudget), where: key, raw: true, transaction });
    const [, created] = await HRWorkforceBudget.findOrCreate({ where: key, defaults: { id: params.id, ...values, createdBy: params.actorId }, transaction });
    if (created) return read();
    const [count] = await HRWorkforceBudget.update(values, { where: { ...key, approved: false }, transaction });
    return count ? read() : null;
  }
  approveBudget(params = {}, transaction = undefined) {
    return updateReturning(HRWorkforceBudget, { approved: true, approvedBy: params.actorId, approvedAt: fn('now') }, { where: { id: params.id }, transaction }, ['id', ['periodStart', 'period_start'], ['periodEnd', 'period_end'], ['branchCode', 'branch_code'], 'department', ['costCenterCode', 'cost_center_code'], ['payrollBudget', 'payroll_budget'], ['headcountBudget', 'headcount_budget'], ['trainingBudget', 'training_budget'], ['recruitmentBudget', 'recruitment_budget'], 'approved', ['approvedBy', 'approved_by'], ['approvedAt', 'approved_at'], ['createdBy', 'created_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]).then((rows) => rows[0] ?? null);
  }
  /** Creates the month's close checklist once; an existing one is kept. Resolves to `[[], { rowCount }]`. */
  async getCloseChecklistInsertPayrollCloseChecklists(params = {}, transaction = undefined) {
    const [, created] = await HRPayrollCloseChecklist.findOrCreate({
      where: { payrollMonth: params.month },
      defaults: { id: params.id, tasks: fromJsonText(params.tasks), createdBy: params.actorId },
      transaction
    });
    return [[], { rowCount: created ? 1 : 0 }];
  }
  getCloseChecklistPayrollCloseChecklists(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.findOne({ attributes: ['id', ['payroll_month', 'payroll_month'], 'tasks', 'status', ['locked_by', 'locked_by'], ['locked_at', 'locked_at'], ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollMonth: params.month }, raw: true, transaction });
  }
  updateCloseChecklist(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.update({ tasks: fromJsonText(params.tasks), status: params.status }, { where: { payrollMonth: params.month }, transaction }).then(([count]) => [[], { rowCount: count }]);
  }
  lockCloseChecklistPayrollCloseChecklists(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.findOne({ attributes: ['id', ['payroll_month', 'payroll_month'], 'tasks', 'status', ['locked_by', 'locked_by'], ['locked_at', 'locked_at'], ['created_by', 'created_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { payrollMonth: params.month }, lock: true, raw: true, transaction });
  }
  lockCloseChecklistPayrollRuns(params = {}, transaction = undefined) {
    return HRPayrollRun.findOne({
      attributes: ['id', 'status', [col('financeEntry.status'), 'finance_status']],
      include: [{ model: HRPayrollFinanceEntry, as: 'financeEntry', attributes: [], required: false }],
      where: { payrollMonth: params.month },
      raw: true,
      transaction
    });
  }
  lockCloseChecklistPayrollBankReconciliations(params = {}, transaction = undefined) {
    return HRPayrollBankReconciliation.findOne({ attributes: ['id'], where: { payrollRunId: params.runId, status: 'matched' }, limit: 1, raw: true, transaction });
  }
  /** Number of the run's lines not paid yet, as `{ count }`. */
  async lockCloseChecklistPayrollLines(params = {}, transaction = undefined) {
    const paid = await HRPayrollPaymentStatus.findAll({ attributes: ['employeeId'], where: { payrollRunId: params.runId, status: 'paid' }, raw: true, transaction });
    const where = { payrollRunId: params.runId };
    if (paid.length) where.employeeId = { [Op.notIn]: paid.map((row) => row.employeeId) };
    return { count: await HRPayrollLine.count({ where, transaction }) };
  }
  lockCloseChecklistUpdatePayrollCloseChecklists(params = {}, transaction = undefined) {
    return HRPayrollCloseChecklist.update({ status: 'locked', lockedBy: params.actorId, lockedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  listEntries(runId) {
    return HRPayrollFinanceEntry.findAll({
      attributes: [...columnAttributes(HRPayrollFinanceEntry), [col('run.payroll_month'), 'payroll_month'], [col('run.status'), 'payroll_status']],
      include: [{ model: HRPayrollRun, as: 'run', attributes: [], required: true }],
      where: runId ? { payrollRunId: runId } : {},
      order: [[col('run.payroll_month'), 'DESC']],
      raw: true
    });
  }
}
