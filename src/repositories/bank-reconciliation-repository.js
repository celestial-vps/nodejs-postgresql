import { fn, Op, col, literal, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AccountingAccount, AccountingBankReconciliation, AccountingBankReconciliationLine, AccountingJournal, AccountingJournalLine } from '../config/models.js';

const SIGNED_AMOUNT = '"AccountingJournalLine"."debit" - "AccountingJournalLine"."credit"';
/** `CAST(date AS date)` of a date-only string or Date, escaped for SQL. */
const sqlDate = (value) => `CAST(${sequelize.escape((value instanceof Date ? value.toISOString() : String(value)).slice(0, 10))} AS date)`;
/** Journal entry dates within 3 days of the statement date. */
const dateWindow = (transactionDate) => ({ [Op.between]: [literal(`${sqlDate(transactionDate)} - 3`), literal(`${sqlDate(transactionDate)} + 3`)] });

/**
 * Journal lines of the account whose debit - credit equals the signed amount, dated within 3 days of the statement
 * date, closest date first then oldest journal (max 20). `excludeIds` leaves out lines already used.
 */
function journalCandidates(params, { attributes, excludeIds = [], transaction }) {
  const where = { accountId: params.accountId, [Op.and]: [sqlWhere(literal(SIGNED_AMOUNT), Op.eq, params.signedAmount)] };
  if (excludeIds.length) where.id = { [Op.notIn]: excludeIds };
  return AccountingJournalLine.findAll({
    attributes,
    include: [{ model: AccountingJournal, as: 'journal', attributes: [], required: true, where: { entryDate: dateWindow(params.transactionDate) } }],
    where,
    order: [[literal(`ABS("journal"."entry_date" - ${sqlDate(params.transactionDate)})`), 'ASC'], [col('journal.created_at'), 'ASC']],
    limit: 20, subQuery: false, raw: true, transaction
  });
}
/**
 * SQL of bank-reconciliation-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class BankReconciliationRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  preview(params = {}, transaction = undefined) {
    return AccountingAccount.findAll({ attributes: ['id'], where: { id: params.accountId, active: true, type: 'asset' }, raw: true, transaction });
  }
  /** Journal lines of the account for exactly the signed amount within 3 days of the date, closest date first (max 20). */
  statementAccountingJournalLines(params = {}, transaction = undefined) {
    return journalCandidates(params, { attributes: [[col('AccountingJournalLine.id'), 'journalLineId'], [col('journal.entry_date'), 'entryDate'],
      [col('journal.description'), 'description'], [literal(SIGNED_AMOUNT), 'signedAmount']], transaction });
  }
  save(params = {}, transaction = undefined) {
    return AccountingBankReconciliation.findAll({ attributes: ['id'], where: { accountId: params.accountId, statementReference: params.reference }, lock: true, raw: true, transaction });
  }
  statementInsertAccountingBankReconciliations(params = {}, transaction = undefined) {
    return AccountingBankReconciliation.create({ id: params.id, accountId: params.accountId, statementReference: params.reference, statementDate: params.statementDate, lineCount: params.lineCount, matchedCount: params.matchedCount, reviewCount: params.reviewCount, createdBy: params.createdBy }, { transaction });
  }
  async statementInsertAccountingBankReconciliationLines(params = {}, transaction = undefined) {
    await AccountingBankReconciliationLine.create({
      id: params.id, reconciliationId: params.reconciliationId, transactionDate: params.transactionDate, description: params.description,
      reference: params.reference, direction: params.direction, amount: params.amount, journalLineId: params.journalLineId,
      matchStatus: params.matchStatus, matchedBy: params.matchedBy, matchedAt: params.journalLineId == null ? null : fn('now')
    }, { transaction });
    return [[], { rowCount: 1 }];
  }
  /** Latest reconciliations with the bank account code and name. */
  list(params = {}, transaction = undefined) {
    return AccountingBankReconciliation.findAll({
      attributes: ['id', 'accountId', [col('account.code'), 'accountCode'], [col('account.name'), 'accountName'], 'statementReference', 'statementDate',
        'lineCount', 'matchedCount', 'reviewCount', 'createdAt'],
      include: [{ model: AccountingAccount, as: 'account', attributes: [], required: true }],
      order: [['createdAt', 'DESC']], limit: params.limit, raw: true, transaction
    });
  }
  /** Statement lines of the reconciliation with the matched journal's date and description, in date order. */
  listLines(params = {}, transaction = undefined) {
    return AccountingBankReconciliationLine.findAll({
      attributes: ['id', [col('reconciliation.account_id'), 'accountId'], 'transactionDate', 'description', 'reference', 'direction', 'amount', 'journalLineId',
        'matchStatus', 'matchedBy', 'matchedAt', [col('journalLine->journal.entry_date'), 'journalDate'], [col('journalLine->journal.description'), 'journalDescription']],
      include: [
        { model: AccountingBankReconciliation, as: 'reconciliation', attributes: [], required: true },
        { model: AccountingJournalLine, as: 'journalLine', attributes: [], required: false, include: [{ model: AccountingJournal, as: 'journal', attributes: [], required: false }] }
      ],
      where: { reconciliationId: params.reconciliationId }, order: [['transactionDate', 'ASC'], ['createdAt', 'ASC']], raw: true, transaction
    });
  }
  statementAccountingBankReconciliations(params = {}, transaction = undefined) {
    return AccountingBankReconciliation.findAll({ attributes: ['id'], where: { id: params.reconciliationId }, raw: true, transaction });
  }
  /** Candidates for a saved statement line: like statementAccountingJournalLines, without lines other statement lines of the reconciliation use. */
  async statementAccountingJournalLines2(params = {}, transaction = undefined) {
    const used = await AccountingBankReconciliationLine.findAll({
      attributes: ['journalLineId'],
      where: { reconciliationId: params.reconciliationId, journalLineId: { [Op.ne]: null }, id: { [Op.ne]: params.lineId } }, raw: true, transaction
    });
    return journalCandidates(params, {
      attributes: [[col('AccountingJournalLine.id'), 'journalLineId'], [col('journal.entry_date'), 'entryDate'], [col('journal.description'), 'description']],
      excludeIds: used.map((row) => row.journalLineId), transaction
    });
  }
  /** The statement line with its bank account, the line row locked FOR UPDATE. */
  matchLine(params = {}, transaction = undefined) {
    return AccountingBankReconciliationLine.findAll({
      attributes: ['id', 'transactionDate', 'direction', 'amount', 'matchStatus', [col('reconciliation.account_id'), 'accountId']],
      include: [{ model: AccountingBankReconciliation, as: 'reconciliation', attributes: [], required: true }],
      where: { id: params.lineId, reconciliationId: params.reconciliationId },
      lock: { level: transaction?.LOCK?.UPDATE ?? 'UPDATE', of: AccountingBankReconciliationLine }, raw: true, transaction
    });
  }
  /** The journal line if it is still a valid, unused match for the statement line (locked FOR UPDATE). */
  async statementAccountingJournalLines3(params = {}, transaction = undefined) {
    const used = await AccountingBankReconciliationLine.findOne({
      attributes: ['id'], where: { reconciliationId: params.reconciliationId, journalLineId: params.journalLineId }, raw: true, transaction
    });
    if (used) return [];
    return AccountingJournalLine.findAll({
      attributes: ['id'],
      include: [{ model: AccountingJournal, as: 'journal', attributes: [], required: true, where: { entryDate: dateWindow(params.transactionDate) } }],
      where: { id: params.journalLineId, accountId: params.accountId, [Op.and]: [sqlWhere(literal(SIGNED_AMOUNT), Op.eq, params.signedAmount)] },
      lock: { level: transaction?.LOCK?.UPDATE ?? 'UPDATE', of: AccountingJournalLine }, raw: true, transaction
    });
  }
  statementUpdateAccountingBankReconciliationLines(params = {}, transaction = undefined) {
    return AccountingBankReconciliationLine.update({ journalLineId: params.journalLineId, matchStatus: 'matched', matchedBy: params.actorId, matchedAt: fn('now') }, { where: { id: params.lineId }, transaction });
  }
  async statementUpdateAccountingBankReconciliations(params = {}, transaction = undefined) {
    const result = await AccountingBankReconciliation.increment({ matchedCount: 1, reviewCount: -1 }, { where: { id: params.reconciliationId }, transaction });
    return [[], { rowCount: Array.isArray(result) && typeof result[1] === 'number' ? result[1] : null }];
  }
}
