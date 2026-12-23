import { Op, fn, col, cast, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { LegalEntity, StoreBranch, AccountingAccount, AccountingIntercompanyElimination, AccountingJournal, AccountingJournalLine } from '../config/models.js';
import { updateReturning, insertReturning, roundDecimal, decimalSubtract } from './model-rows.js';
/**
 * SQL of accounting-consolidation-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class AccountingConsolidationRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  listEntitiesLegalEntities(params = {}, transaction = undefined) {
    return LegalEntity.findAll({ attributes: ['id', 'code', 'name', 'taxId', 'functionalCurrency', 'active'], order: [['name', 'ASC']], raw: true, transaction });
  }
  listEntitiesStoreBranches(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id', 'code', 'name', 'legalEntityId'], where: { legalEntityId: { [Op.in]: params.ids } }, order: [['name', 'ASC']], raw: true, transaction });
  }
  statementStoreBranches(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id'], where: { id: params.ids, active: true }, lock: true, raw: true, transaction });
  }
  /** Codes of the branches already assigned to another legal entity (any entity when `entityId` is null). */
  statementStoreBranches2(params = {}, transaction = undefined) {
    return StoreBranch.findAll({
      attributes: ['code'],
      where: { id: { [Op.in]: params.ids }, legalEntityId: { [Op.ne]: params.entityId ?? '00000000-0000-0000-0000-000000000000', [Op.not]: null } },
      raw: true, transaction
    });
  }
  statementUpdateLegalEntities(params = {}, transaction = undefined) {
    return updateReturning(LegalEntity, { code: params.code, name: params.name, taxId: params.taxId, functionalCurrency: params.currency }, { where: { id: params.id }, transaction }, ['id', 'code', 'name', 'taxId', 'functionalCurrency', 'active']);
  }
  async statementUpdateStoreBranches(params = {}, transaction = undefined) {
    const [rowCount] = await StoreBranch.update({ legalEntityId: null }, { where: { legalEntityId: params.id }, transaction });
    return [[], { rowCount }];
  }
  statementInsertLegalEntities(params = {}, transaction = undefined) {
    return insertReturning(LegalEntity, { id: params.id, code: params.code, name: params.name, taxId: params.taxId, functionalCurrency: params.currency, createdBy: params.actorId }, { transaction }, ['id', 'code', 'name', 'taxId', 'functionalCurrency', 'active']);
  }
  async statementUpdateStoreBranches2(params = {}, transaction = undefined) {
    const [rowCount] = await StoreBranch.update({ legalEntityId: params.entityId }, { where: { id: { [Op.in]: params.branchIds } }, transaction });
    return [[], { rowCount }];
  }
  trialBalanceLegalEntities(params = {}, transaction = undefined) {
    return LegalEntity.findAll({ attributes: ['id', 'code', 'name', 'functionalCurrency'], where: { id: params.entityId, active: true }, raw: true, transaction });
  }
  /** Debit, credit and balance per account of the entity's branch journals in the period, by account code. */
  trialBalanceAccountingJournalLines(params = {}, transaction = undefined) {
    const total = (expression) => cast(cast(fn('COALESCE', fn('SUM', expression), 0), 'numeric(18,2)'), 'text');
    return AccountingJournalLine.findAll({
      attributes: [[col('account.id'), 'accountId'], [col('account.code'), 'accountCode'], [col('account.name'), 'accountName'], [col('account.type'), 'accountType'],
        [total(col('AccountingJournalLine.debit')), 'debit'], [total(col('AccountingJournalLine.credit')), 'credit'],
        [total(literal('"AccountingJournalLine"."debit" - "AccountingJournalLine"."credit"')), 'balance']],
      include: [
        {
          model: AccountingJournal, as: 'journal', attributes: [], required: true, where: { entryDate: { [Op.between]: [params.from, params.to] } },
          include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true, where: { legalEntityId: params.entityId } }]
        },
        { model: AccountingAccount, as: 'account', attributes: [], required: true }
      ],
      group: [col('account.id'), col('account.code'), col('account.name'), col('account.type')], order: [[col('account.code'), 'ASC']], raw: true, transaction
    });
  }
  /** The entity's eliminations in the period as trial-balance rows: each debits one account and credits another. */
  async trialBalanceAccountingIntercompanyEliminations(params = {}, transaction = undefined) {
    const where = { entityId: params.entityId, entryDate: { [Op.between]: [params.from, params.to] } };
    const sideTotals = (accountColumn) => AccountingIntercompanyElimination.findAll({
      attributes: [[col(accountColumn), 'accountId'], [fn('SUM', col('amount')), 'amount']], where, group: [col(accountColumn)], raw: true, transaction
    });
    const [debits, credits] = [await sideTotals('debit_account_id'), await sideTotals('credit_account_id')];
    const accountIds = [...new Set([...debits, ...credits].map((row) => row.accountId))];
    if (!accountIds.length) return [];
    const accounts = await AccountingAccount.findAll({ attributes: ['id', 'code', 'name', 'type'], where: { id: { [Op.in]: accountIds } }, raw: true, transaction });
    const debitBy = new Map(debits.map((row) => [row.accountId, row.amount]));
    const creditBy = new Map(credits.map((row) => [row.accountId, row.amount]));
    const money = (value) => roundDecimal(value, 2);
    return accounts.map((account) => {
      const debit = debitBy.get(account.id) ?? '0';
      const credit = creditBy.get(account.id) ?? '0';
      return {
        accountId: account.id, accountCode: account.code, accountName: account.name, accountType: account.type,
        debit: money(debit), credit: money(credit), balance: money(decimalSubtract(debit, credit))
      };
    }).sort((a, b) => (a.accountCode < b.accountCode ? -1 : a.accountCode > b.accountCode ? 1 : 0));
  }
  statementStoreBranches3(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id', 'code', 'name'], where: { legalEntityId: params.entityId, active: true }, order: [['name', 'ASC']], raw: true, transaction });
  }
  /** The entity's latest 500 eliminations with counterparty and account names. */
  listEliminations(params = {}, transaction = undefined) {
    return AccountingIntercompanyElimination.findAll({
      attributes: ['id', 'entityId', 'counterpartyEntityId', [col('counterparty.name'), 'counterpartyName'], 'entryDate', 'reference', 'description', 'amount',
        [col('debitAccount.code'), 'debitAccountCode'], [col('debitAccount.name'), 'debitAccountName'],
        [col('creditAccount.code'), 'creditAccountCode'], [col('creditAccount.name'), 'creditAccountName']],
      include: [
        { model: LegalEntity, as: 'counterparty', attributes: [], required: true },
        { model: AccountingAccount, as: 'debitAccount', attributes: [], required: true },
        { model: AccountingAccount, as: 'creditAccount', attributes: [], required: true }
      ],
      where: { entityId: params.entityId }, order: [['entryDate', 'DESC'], ['createdAt', 'DESC']], limit: 500, raw: true, transaction
    });
  }
  createEliminationLegalEntities(params = {}, transaction = undefined) {
    return LegalEntity.findAll({ attributes: ['id'], where: { id: params.ids, active: true }, raw: true, transaction });
  }
  createEliminationAccountingAccounts(params = {}, transaction = undefined) {
    return AccountingAccount.findAll({ attributes: ['id'], where: { id: params.ids, active: true }, raw: true, transaction });
  }
  createEliminationInsertAccountingIntercompanyEliminations(params = {}, transaction = undefined) {
    return insertReturning(AccountingIntercompanyElimination, {
      id: params.id, entityId: params.entityId, counterpartyEntityId: params.counterpartyEntityId, entryDate: params.entryDate, reference: params.reference,
      description: params.description, amount: params.amount, debitAccountId: params.debitAccountId, creditAccountId: params.creditAccountId, createdBy: params.userId
    }, { transaction }, ['id', 'entityId', 'entryDate', 'reference', 'description', 'amount']);
  }
}
