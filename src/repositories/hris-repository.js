import { QueryTypes, Op, fn, Sequelize, col, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HRCompensationChangeRequest, HRExpenseClaim, HRExpenseApprovalStep, HRPayoutAccountHistory, HRPayoutAccountChangeRequest, HREmployeeLoan, HREmployeeHistory, HREmployee, HREmployeeLoanPayment, HREmployeePayoutAccount, HRExpenseApprovalTier, HRExpensePolicy } from '../config/models.js';
import { fromJsonText, insertReturning, columnAttributes } from './model-rows.js';
/**
 * SQL of hris-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class HrisRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Applies approved compensation changes effective by `startDate` to the employees' base salary and allowance (the
   * latest effective change per employee). Resolves like an untyped write: `[[], { rowCount }]`.
   */
  async createPayrollRunUpdateEmployees(params = {}, transaction = undefined) {
    const changes = await HRCompensationChangeRequest.findAll({
      attributes: ['employeeId', 'newSalary', 'newAllowance', 'effectiveDate', 'createdAt'],
      where: { status: 'approved', effectiveDate: { [Op.lte]: params.startDate } },
      order: [['effectiveDate', 'ASC'], ['createdAt', 'ASC']], raw: true, transaction
    });
    const latest = new Map(changes.map((change) => [change.employeeId, change]));
    let rowCount = 0;
    for (const [employeeId, change] of latest) {
      const [count] = await HREmployee.update({ monthlyBaseSalary: change.newSalary, monthlyFixedAllowance: change.newAllowance }, { where: { id: employeeId }, transaction });
      rowCount += count;
    }
    return [[], { rowCount }];
  }
  createPayrollRunUpdateCompensationChangeRequests(params = {}, transaction = undefined) {
    return HRCompensationChangeRequest.update({ status: 'applied', appliedAt: fn('now') }, { where: { status: 'approved', effectiveDate: { [Op.lte]: params.startDate } }, transaction });
  }
  createPayrollRunEmployeeLoans(params = {}, transaction = undefined) {
    return HREmployeeLoan.findAll({ attributes: ['id', ['employee_id', 'employee_id'], 'principal', 'balance', ['installment_amount', 'installment_amount'], ['start_month', 'start_month'], 'status', ['approved_by', 'approved_by'], ['created_by', 'created_by'], 'reason', ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { employeeId: params.employeeIds, status: 'active', balance: { [Op.gt]: 0 }, startMonth: { [Op.lte]: params.payrollMonth } }, order: [['createdAt', 'ASC']], raw: true, transaction });
  }
  statementEmployeeLoans(params = {}, transaction = undefined) {
    return HREmployeeLoan.findOne({ attributes: ['id', ['employee_id', 'employee_id'], 'principal', 'balance', ['installment_amount', 'installment_amount'], ['start_month', 'start_month'], 'status', ['approved_by', 'approved_by'], ['created_by', 'created_by'], 'reason', ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id, status: 'active' }, lock: true, raw: true, transaction });
  }
  /** Records one loan instalment per payroll run; a repeat is ignored. Resolves to `[[], { rowCount }]`. */
  async statementInsertEmployeeLoanPayments(params = {}, transaction = undefined) {
    const [, created] = await HREmployeeLoanPayment.findOrCreate({
      where: { loanId: params.loanId, payrollRunId: params.runId },
      defaults: { id: params.id, amount: params.amount },
      transaction
    });
    return [[], { rowCount: created ? 1 : 0 }];
  }
  /** Sets the remaining balance; a loan with nothing left is paid. Resolves to `[[], { rowCount }]`. */
  async statementUpdateEmployeeLoans(params = {}, transaction = undefined) {
    const [count] = await HREmployeeLoan.update(
      { balance: params.balance, status: Number(params.balance) === 0 ? 'paid' : 'active' },
      { where: { id: params.id }, transaction }
    );
    return [[], { rowCount: count }];
  }
  statementInsertEmployeeHistory(params = {}, transaction = undefined) {
    return HREmployeeHistory.create({ id: params.id, employeeId: params.employeeId, effectiveDate: params.effectiveDate, changeType: 'position', oldValue: fromJsonText(params.oldValue), newValue: fromJsonText(params.newValue), reason: params.reason, recordedBy: params.actorId }, { transaction });
  }
  createExpenseClaimExpenseClaims(params = {}, transaction = undefined) {
    return HRExpenseClaim.findOne({ attributes: ['id'], where: { employeeId: params.employeeId, duplicateFingerprint: params.fingerprint, status: { [Op.ne]: 'rejected' } }, limit: 1, raw: true, transaction });
  }
  /** The expense policy in force on the expense date; department and job title specific policies win, then the latest. */
  createExpenseClaimExpensePolicies(params = {}, transaction = undefined) {
    return HRExpensePolicy.findOne({
      attributes: columnAttributes(HRExpensePolicy),
      where: {
        active: true,
        category: params.category,
        effectiveFrom: { [Op.lte]: params.expenseDate },
        [Op.and]: [
          { [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: params.expenseDate } }] },
          { [Op.or]: [{ department: null }, { department: params.department ?? null }] },
          { [Op.or]: [{ jobTitle: null }, { jobTitle: params.jobTitle ?? null }] }
        ]
      },
      order: [['department', 'ASC NULLS LAST'], ['jobTitle', 'ASC NULLS LAST'], ['effectiveFrom', 'DESC']],
      raw: true,
      transaction
    });
  }
  /** Total of the employee's non-rejected claims in a category during the month starting at monthStart. */
  statementExpenseClaims(params = {}, transaction = undefined) {
    const monthStart = sequelize.escape(String(params.monthStart));
    return HRExpenseClaim.findOne({
      attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'amount']],
      where: {
        employeeId: params.employeeId,
        category: params.category,
        status: { [Op.ne]: 'rejected' },
        expenseDate: { [Op.gte]: params.monthStart, [Op.lt]: literal(`CAST(${monthStart} AS date) + INTERVAL '1 month'`) }
      },
      raw: true,
      transaction
    });
  }
  statementExpenseApprovalTiers(params = {}, transaction = undefined) {
    return HRExpenseApprovalTier.findAll({
      attributes: columnAttributes(HRExpenseApprovalTier),
      where: {
        active: true,
        minAmount: { [Op.lte]: params.amount },
        [Op.or]: [{ maxAmount: null }, { maxAmount: { [Op.gte]: params.amount } }]
      },
      order: [['step', 'ASC']],
      raw: true,
      transaction
    });
  }
  statementExpenseApprovalSteps(params = {}, transaction = undefined) {
    return HRExpenseApprovalStep.findAll({ attributes: ['step'], where: { claimId: params.claimId }, raw: true, transaction });
  }
  statementInsertExpenseApprovalSteps(params = {}, transaction = undefined) {
    return HRExpenseApprovalStep.create({ id: params.id, claimId: params.claimId, step: params.step, approverId: params.actorId, decision: 'approved', note: params.note }, { transaction });
  }
  savePayoutAccountEmployeePayoutAccounts(params = {}, transaction = undefined) {
    return this.sameAccountElsewhere(params, [[col('employee.id'), 'id'], [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name']], transaction);
  }
  savePayoutAccountInsertPayoutAccountHistory(params = {}, transaction = undefined) {
    return HRPayoutAccountHistory.create({ id: params.id, employeeId: params.employeeId, bankName: params.bankName, accountHolder: params.accountHolder, maskedNumber: params.maskedNumber, fingerprint: params.fingerprint, changedBy: params.actorId, changeReason: params.reason }, { transaction });
  }
  requestPayoutAccountChangePayoutAccountChangeRequests(params = {}, transaction = undefined) {
    return HRPayoutAccountChangeRequest.findOne({ attributes: ['id'], where: { employeeId: params.employeeId, status: 'pending' }, raw: true, transaction });
  }
  requestPayoutAccountChangeInsertPayoutAccountChangeRequests(params = {}, transaction = undefined) {
    return insertReturning(HRPayoutAccountChangeRequest, { id: params.id, employeeId: params.employeeId, bankName: params.bankName, accountHolder: params.accountHolder, encryptedAccountNumber: params.encrypted, encryptionIv: params.iv, encryptionTag: params.tag, accountFingerprint: params.fingerprint, reason: params.reason, requestedBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['bankName', 'bank_name'], ['accountHolder', 'account_holder'], ['accountFingerprint', 'account_fingerprint'], 'reason', 'status', ['createdAt', 'created_at']]).then((rows) => rows[0] ?? null);
  }
  decidePayoutAccountChange(params = {}, transaction = undefined) {
    return HRPayoutAccountChangeRequest.findOne({ attributes: ['id', ['employee_id', 'employee_id'], ['bank_name', 'bank_name'], ['account_holder', 'account_holder'], ['encrypted_account_number', 'encrypted_account_number'], ['encryption_iv', 'encryption_iv'], ['encryption_tag', 'encryption_tag'], ['account_fingerprint', 'account_fingerprint'], 'reason', 'status', ['requested_by', 'requested_by'], ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  statementUpdatePayoutAccountChangeRequests(params = {}, transaction = undefined) {
    return HRPayoutAccountChangeRequest.update({ status: 'rejected', decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  statementEmployeePayoutAccounts(params = {}, transaction = undefined) {
    return this.sameAccountElsewhere(params, [[col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name']], transaction);
  }
  statementInsertPayoutAccountHistory(params = {}, transaction = undefined) {
    return HRPayoutAccountHistory.create({ id: params.historyId, employeeId: params.employeeId, bankName: params.bankName, accountHolder: params.accountHolder, maskedNumber: params.masked, fingerprint: params.fingerprint, changedBy: params.actorId, changeReason: params.reason }, { transaction });
  }
  statementUpdatePayoutAccountChangeRequests2(params = {}, transaction = undefined) {
    return HRPayoutAccountChangeRequest.update({ status: 'approved', decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
  /** Payout account change requests, newest first; `status` other than 'all' filters them. */
  listPayoutAccountChanges(params = {}, transaction = undefined) {
    return HRPayoutAccountChangeRequest.findAll({
      attributes: [...['id', 'employee_id', 'bank_name', 'account_holder', 'account_fingerprint', 'reason', 'status', 'requested_by', 'decided_by', 'decision_note', 'created_at']
        .map((column) => [col(`HRPayoutAccountChangeRequest.${column}`), column]), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: params.status && params.status !== 'all' ? { status: params.status } : {},
      order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  /** Other employees whose payout account has the same fingerprint. */
  sameAccountElsewhere(params, attributes, transaction) {
    return HREmployeePayoutAccount.findAll({
      attributes,
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { accountFingerprint: params.fingerprint, employeeId: { [Op.ne]: params.employeeId } },
      raw: true,
      transaction
    });
  }
}
