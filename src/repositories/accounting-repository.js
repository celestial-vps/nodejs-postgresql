import { Op, fn, col, literal, cast, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AccountingFxRate, AccountingJournalDraft, AccountingJournalDraftLine, AccountingFxRevaluationRun, AccountingAccount, AccountingJournal, AccountingJournalLine, AccountingAssetDepreciation, AccountingAssetSchedule, Equipment, InventoryLocation, InventoryLoss, InventoryWarehouse, PurchaseOrder, PurchaseOrderReceipt, Sale, SaleReturn } from '../config/models.js';
import { insertReturning, columnAttributes, fromJsonText, upsertReturning } from './model-rows.js';
/**
 * SQL of accounting-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class AccountingRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  statementAccountingFxRates(params = {}, transaction = undefined) {
    return AccountingFxRate.findAll({ attributes: [['functional_units_per_unit', 'rate']], where: { currencyCode: params.currencyCode, effectiveDate: { [Op.lte]: params.entryDate } }, order: [['effectiveDate', 'DESC']], limit: 1, raw: true, transaction });
  }
  /** Lines of the given drafts with their account code and name, in line order. */
  listUnpostedJournalDrafts(params = {}, transaction = undefined) {
    return AccountingJournalDraftLine.findAll({
      attributes: ['draftId', 'id', 'accountId', [col('account.code'), 'accountCode'], [col('account.name'), 'accountName'], 'description', 'debit', 'credit'],
      include: [{ model: AccountingAccount, as: 'account', attributes: [], required: true }],
      where: { draftId: { [Op.in]: params.draftIds } }, order: [['position', 'ASC']], raw: true, transaction
    });
  }
  statementInsertAccountingJournalDrafts(params = {}, transaction = undefined) {
    return insertReturning(AccountingJournalDraft, { branchId: params.branchId, entryDate: params.entryDate, description: params.description, currencyCode: params.currencyCode, exchangeRate: params.exchangeRate, createdBy: params.createdBy }, { transaction }, ['id']);
  }
  /** Inserts the draft lines given as JSON text (`[{ account_id, description, debit, credit, position }]`). */
  async statementInsertAccountingJournalDraftLines(params = {}, transaction = undefined) {
    const lines = fromJsonText(params.lines);
    const created = await AccountingJournalDraftLine.bulkCreate(lines.map((line) => ({
      draftId: params.draftId, accountId: line.account_id, description: line.description ?? null,
      debit: line.debit, credit: line.credit, position: line.position
    })), { transaction });
    return [undefined, created.length];
  }
  /** The draft row (column-named keys, like `SELECT *`), locked FOR UPDATE. */
  postJournalDraftAccountingJournalDrafts(params = {}, transaction = undefined) {
    return AccountingJournalDraft.findAll({ attributes: columnAttributes(AccountingJournalDraft), where: { id: params.draftId }, lock: true, raw: true, transaction });
  }
  postJournalDraftAccountingJournalDraftLines(params = {}, transaction = undefined) {
    return AccountingJournalDraftLine.findAll({ attributes: ['accountId', 'description', 'debit', 'credit'], where: { draftId: params.draftId }, order: [['position', 'ASC']], raw: true, transaction });
  }
  postJournalDraftUpdateAccountingJournalDrafts(params = {}, transaction = undefined) {
    return AccountingJournalDraft.update({ status: 'posted', postedJournalId: params.journalId, postedAt: fn('now') }, { where: { id: params.draftId, status: 'draft' }, transaction });
  }
  functionalCurrency(params = {}, transaction = undefined) {
    return AccountingFxRate.findAll({
      attributes: ['id', 'currencyCode', 'effectiveDate', 'functionalUnitsPerUnit', 'source', 'recordedBy', 'createdAt'],
      where: params.currencyCode == null ? {} : { currencyCode: params.currencyCode },
      order: [['effectiveDate', 'DESC'], ['currencyCode', 'ASC']], raw: true, transaction
    });
  }
  /** One rate per currency and date: a second rate for the same day replaces the first. */
  statementInsertAccountingFxRates(params = {}, transaction = undefined) {
    return upsertReturning(AccountingFxRate, {
      id: params.id, currencyCode: params.currencyCode, effectiveDate: params.effectiveDate, functionalUnitsPerUnit: params.rate,
      source: params.source, recordedBy: params.actorId
    }, ['currencyCode', 'effectiveDate'], ['functionalUnitsPerUnit', 'source', 'recordedBy'], { transaction },
    ['id', 'currencyCode', 'effectiveDate', 'functionalUnitsPerUnit', 'source', 'recordedBy', 'createdAt']);
  }
  revalueForeignCurrencyQuery(params = {}, transaction = undefined) {
    return this.db.query('SELECT pg_advisory_xact_lock(hashtext(:scope), hashtext(:asOf))', { replacements: params, transaction });
  }
  revalueForeignCurrencyAccountingFxRevaluationRuns(params = {}, transaction = undefined) {
    return AccountingFxRevaluationRun.findAll({ attributes: ['id', ['as_of_date', 'asOf'], 'journalId', 'exchangeRates'], where: { asOfDate: params.asOf }, lock: true, raw: true, transaction });
  }
  /** Number of accounts revalued by the journal, as `[{ total }]`. */
  async statementAccountingJournalLines(params = {}, transaction = undefined) {
    const total = await AccountingJournalLine.count({
      where: { journalId: params.journalId, revaluationCurrency: { [Op.ne]: null } }, distinct: true, col: 'accountId', transaction
    });
    return [{ total }];
  }
  /**
   * Foreign-currency balances up to `asOf` per account and currency (the line's revaluation currency, else the
   * journal currency), for journals not in the functional currency or lines already revalued; zero balances left out.
   */
  statementAccountingJournalLines2(params = {}, transaction = undefined) {
    const currency = fn('COALESCE', col('AccountingJournalLine.revaluation_currency'), col('journal.currency_code'));
    const foreign = fn('SUM', literal('"AccountingJournalLine"."currency_debit" - "AccountingJournalLine"."currency_credit"'));
    const functional = fn('SUM', literal('"AccountingJournalLine"."debit" - "AccountingJournalLine"."credit"'));
    return AccountingJournalLine.findAll({
      attributes: ['accountId', [col('account.code'), 'accountCode'], [col('account.name'), 'accountName'], [currency, 'currencyCode'],
        [cast(cast(foreign, 'numeric(18,2)'), 'text'), 'foreignBalance'], [cast(cast(functional, 'numeric(18,2)'), 'text'), 'functionalBalance']],
      include: [
        { model: AccountingJournal, as: 'journal', attributes: [], required: true, where: { entryDate: { [Op.lte]: params.asOf } } },
        { model: AccountingAccount, as: 'account', attributes: [], required: true }
      ],
      where: { [Op.or]: [{ '$journal.currency_code$': { [Op.ne]: params.functionalCurrency } }, { revaluationCurrency: { [Op.ne]: null } }] },
      group: [col('AccountingJournalLine.account_id'), col('account.code'), col('account.name'), currency],
      having: sqlWhere(foreign, Op.ne, 0), raw: true, transaction
    });
  }
  statementAccountingFxRates2(params = {}, transaction = undefined) {
    return AccountingFxRate.findAll({ attributes: [['functional_units_per_unit', 'rate']], where: { currencyCode: params.currencyCode, effectiveDate: { [Op.lte]: params.asOf } }, order: [['effectiveDate', 'DESC']], limit: 1, raw: true, transaction });
  }
  async statementInsertAccountingFxRevaluationRuns(params = {}, transaction = undefined) {
    await AccountingFxRevaluationRun.create({
      id: params.id, asOfDate: params.asOf, journalId: params.journalId, exchangeRates: fromJsonText(params.rates), createdBy: params.actorId
    }, { transaction });
    return [[], { rowCount: 1 }];
  }
  async statementAccountingJournals(params = {}, transaction = undefined) {
    return [{ total: await AccountingJournal.count({ transaction }) }];
  }
  /** Balance (debit - credit) of the accounts up to `asOf`, as `[{ balance }]` with 2 decimals. */
  statementAccountingJournalLines3(params = {}, transaction = undefined) {
    const balance = fn('COALESCE', fn('SUM', literal('"AccountingJournalLine"."debit" - "AccountingJournalLine"."credit"')), 0);
    return AccountingJournalLine.findAll({
      attributes: [[cast(cast(balance, 'numeric(16,2)'), 'text'), 'balance']],
      include: [{ model: AccountingJournal, as: 'journal', attributes: [], required: true, where: { entryDate: { [Op.lte]: params.asOf } } }],
      where: { accountId: { [Op.in]: params.accountIds } }, raw: true, transaction
    });
  }
  /** Cash inflow and outflow of the accounts per source type (POS sales, returns, expenses) in the history window. */
  statementAccountingJournalLines4(params = {}, transaction = undefined) {
    const money = (expression) => cast(cast(fn('COALESCE', fn('SUM', fn('GREATEST', literal(expression), 0)), 0), 'numeric(16,2)'), 'text');
    return AccountingJournalLine.findAll({
      attributes: [[col('journal.source_type'), 'sourceType'],
        [money('"AccountingJournalLine"."debit" - "AccountingJournalLine"."credit"'), 'inflow'],
        [money('"AccountingJournalLine"."credit" - "AccountingJournalLine"."debit"'), 'outflow']],
      include: [{
        model: AccountingJournal, as: 'journal', attributes: [], required: true,
        where: { entryDate: { [Op.between]: [params.historyStart, params.asOf] }, sourceType: { [Op.in]: ['pos_sale', 'pos_sale_return', 'operating_expense'] } }
      }],
      where: { accountId: { [Op.in]: params.accountIds } }, group: [col('journal.source_type')], raw: true, transaction
    });
  }
  /** Unposted drafts, newest first; `branchIds` (a list) limits them to those branches. */
  listUnpostedJournalDrafts2(params = {}, transaction = undefined) {
    const where = { status: 'draft' };
    if (Array.isArray(params.branchIds)) where.branchId = { [Op.in]: params.branchIds };
    return AccountingJournalDraft.findAll({
      attributes: ['id', 'branchId', 'entryDate', 'description', 'currencyCode', 'exchangeRate', 'createdBy', 'createdAt'],
      where, order: [['entryDate', 'DESC'], ['createdAt', 'DESC']], raw: true, transaction
    });
  }
  /** Branch of the document a journal comes from (sale, return, receipt, loss, asset), as `{ branchId }` or null. */
  async findJournalSourceBranch(sourceType, sourceId, transaction) {
    const warehouse = (as = 'warehouse') => ({ model: InventoryWarehouse, as, attributes: [], required: true });
    const sources = {
      pos_sale: [Sale, 'warehouse.branch_id', [warehouse()]],
      pos_sale_return: [SaleReturn, 'sale->warehouse.branch_id', [{ model: Sale, as: 'sale', attributes: [], required: true, include: [warehouse()] }]],
      po_receipt: [PurchaseOrderReceipt, 'purchaseOrder->warehouse.branch_id', [{ model: PurchaseOrder, as: 'purchaseOrder', attributes: [], required: true, include: [warehouse()] }]],
      inventory_loss: [InventoryLoss, 'location->warehouse.branch_id', [{ model: InventoryLocation, as: 'location', attributes: [], required: true, include: [warehouse()] }]],
      fixed_asset_acquisition: [Equipment, 'Equipment.branch_id', []],
      asset_depreciation: [AccountingAssetDepreciation, 'schedule->equipment.branch_id', [{
        model: AccountingAssetSchedule, as: 'schedule', attributes: [], required: true,
        include: [{ model: Equipment, as: 'equipment', attributes: [], required: true }]
      }]]
    };
    const source = sources[sourceType];
    if (!source) return null;
    const [model, branchColumn, include] = source;
    return model.findOne({ attributes: [[col(branchColumn), 'branchId']], include, where: { id: sourceId }, raw: true, transaction });
  }
}
