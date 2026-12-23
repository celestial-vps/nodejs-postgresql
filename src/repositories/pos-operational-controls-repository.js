import { Op, fn, Sequelize, col } from 'sequelize';
import { sequelize } from '../config/database.js';
import { PosCashFund, PosCashFundTransaction, PosCashHandoff, PosBankStatementRow, PosBankStatementImport, InventoryWarehouse, FulfillmentPickupSlot, AccountingOpenItem, FulfillmentOrder, Sale, SaleReturn } from '../config/models.js';
import { insertReturning, updateReturning, decimalSubtract } from './model-rows.js';
/**
 * SQL of pos-operational-controls-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class PosOperationalControlsRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  assertCashFundAccess(params = {}, transaction = undefined) {
    return PosCashFund.findAll({ attributes: ['branchId'], where: { id: params.fundId }, raw: true, transaction });
  }
  async statementSales(params = {}, transaction = undefined) {
    const rows = await Sale.findAll({
      attributes: ['id', 'total', 'giftCardAmount', 'storeCreditAmount'],
      where: {
        status: 'done',
        paymentMethod: ['bank_transfer', 'card', 'qris', 'edc'],
        [Op.or]: [{ paymentReference: params.reference }, this.idTextEquals('Sale.id', params.reference)]
      },
      lock: true,
      raw: true,
      transaction
    });
    return rows.map((row) => ({ id: row.id, expected_amount: decimalSubtract(decimalSubtract(row.total, row.giftCardAmount), row.storeCreditAmount) }));
  }
  async statementAccountingOpenItems(params = {}, transaction = undefined) {
    const rows = await AccountingOpenItem.findAll({
      attributes: ['id', 'kind', 'total', 'settledAmount'],
      where: {
        status: { [Op.ne]: 'paid' },
        [Op.and]: [Sequelize.where(fn('lower', col('reference')), fn('lower', params.reference))]
      },
      order: [['createdAt', 'DESC']],
      lock: true,
      raw: true,
      transaction
    });
    return rows.map((row) => ({ id: row.id, kind: row.kind, expected_amount: decimalSubtract(row.total, row.settledAmount) }));
  }
  statementSaleReturns(params = {}, transaction = undefined) {
    return SaleReturn.findAll({
      attributes: ['id', ['refund_amount', 'expected_amount']],
      where: { [Op.and]: [this.idTextEquals('SaleReturn.id', params.reference)] },
      raw: true,
      transaction
    });
  }
  createCashFund(params = {}, transaction = undefined) {
    return insertReturning(PosCashFund, { id: params.id, branchId: params.branchId, code: params.code, name: params.name, fixedFloat: params.fixedFloat, balance: params.fixedFloat, custodianId: params.custodianId, createdBy: params.actorId }, { transaction }, ['id', 'branchId', 'code', 'name', 'fixedFloat', 'balance', 'custodianId', 'active', 'createdAt']);
  }
  listCashFunds(params = {}, transaction = undefined) {
    const branchIds = this.branchIdList(params.branchIds);
    return PosCashFund.findAll({
      attributes: ['id', 'branchId', 'code', 'name', 'fixedFloat', 'balance', 'custodianId', 'active', 'updatedAt'],
      where: branchIds ? { branchId: branchIds } : {},
      order: [['branchId', 'ASC NULLS FIRST'], ['code', 'ASC']],
      raw: true,
      transaction
    });
  }
  postCashFundTransaction(params = {}, transaction = undefined) {
    return PosCashFund.findAll({ attributes: ['id', ['fixed_float', 'fixed_float'], 'balance', 'active'], where: { id: params.fundId }, lock: true, raw: true, transaction });
  }
  statementUpdatePosCashFunds(params = {}, transaction = undefined) {
    return updateReturning(PosCashFund, { balance: params.balance }, { where: { id: params.fundId }, transaction }, ['id']);
  }
  statementInsertPosCashFundTransactions(params = {}, transaction = undefined) {
    return PosCashFundTransaction.create({ id: params.id, fundId: params.fundId, transactionType: params.transactionType, amount: params.amount, reference: params.reference, description: params.description, receiptReference: params.receiptReference, balanceAfter: params.balance, createdBy: params.actorId }, { transaction });
  }
  listCashFundTransactions(params = {}, transaction = undefined) {
    return PosCashFundTransaction.findAll({ attributes: ['id', 'fundId', 'transactionType', 'amount', 'reference', 'description', 'receiptReference', 'balanceAfter', 'createdBy', 'createdAt'], where: { fundId: params.fundId }, order: [['createdAt', 'DESC']], limit: params.limit, raw: true, transaction });
  }
  statementInsertPosCashHandoffs(params = {}, transaction = undefined) {
    return insertReturning(PosCashHandoff, { id: params.id, branchId: params.branchId, fromUserId: params.actorId, toUserId: params.toUserId, safeReference: params.safeReference, amount: params.amount, note: params.note }, { transaction }, ['id', 'fromUserId', 'toUserId', 'branchId', 'safeReference', 'amount', 'status', 'note', 'createdAt']);
  }
  listCashHandoffs(params = {}, transaction = undefined) {
    const branchIds = this.branchIdList(params.branchIds);
    return PosCashHandoff.findAll({
      attributes: ['id', 'branchId', 'fromUserId', 'toUserId', 'safeReference', 'amount', 'status', 'note', 'decisionNote', 'decidedBy', 'decidedAt', 'createdAt'],
      where: {
        ...(params.status === 'all' ? {} : { status: params.status }),
        ...(branchIds ? { branchId: branchIds } : {})
      },
      order: [['createdAt', 'DESC']],
      limit: params.limit,
      raw: true,
      transaction
    });
  }
  decideCashHandoffPosCashHandoffs(params = {}, transaction = undefined) {
    return PosCashHandoff.findAll({ attributes: ['branchId'], where: { id: params.id }, raw: true, transaction });
  }
  decideCashHandoffUpdatePosCashHandoffs(params = {}, transaction = undefined) {
    return updateReturning(PosCashHandoff, { status: params.status, decisionNote: params.decisionNote, decidedBy: params.actorId, decidedAt: fn('now') }, { where: { id: params.id, status: 'pending', fromUserId: { [Op.ne]: params.actorId } }, transaction }, ['id', 'fromUserId', 'toUserId', 'safeReference', 'amount', 'status', 'decisionNote', 'decidedBy', 'decidedAt']);
  }
  /** Registers a statement once per (account, reference): `[{ id }]` when created, `[]` when it was imported before. */
  async importBankStatement(params = {}, transaction = undefined) {
    const [statement, created] = await PosBankStatementImport.findOrCreate({
      where: { accountLabel: params.accountLabel, statementReference: params.statementReference },
      defaults: { id: params.id, statementHash: params.statementHash, rowCount: params.rowCount, importedBy: params.actorId },
      transaction
    });
    return created ? [{ id: statement.id }] : [];
  }
  statementInsertPosBankStatementRows(params = {}, transaction = undefined) {
    return PosBankStatementRow.create({ id: params.id, importId: params.importId, rowNumber: params.rowNumber, transactionDate: params.transactionDate, reference: params.reference, description: params.description, direction: params.direction, amount: params.amount, matchType: params.matchType, matchedId: params.matchedId, expectedAmount: params.expectedAmount }, { transaction });
  }
  statementUpdatePosBankStatementImports(params = {}, transaction = undefined) {
    return PosBankStatementImport.update({ matchedCount: params.matchedCount, unmatchedCount: params.unmatchedCount }, { where: { id: params.id }, transaction });
  }
  listBankStatements(params = {}, transaction = undefined) {
    return PosBankStatementImport.findAll({ attributes: ['id', 'accountLabel', 'statementReference', 'rowCount', 'matchedCount', 'unmatchedCount', 'importedAt'], order: [['importedAt', 'DESC']], limit: params.limit, raw: true, transaction });
  }
  getBankStatementRows(params = {}, transaction = undefined) {
    return PosBankStatementRow.findAll({ attributes: ['rowNumber', 'transactionDate', 'reference', 'description', 'direction', 'amount', 'matchType', 'matchedId', 'expectedAmount'], where: { importId: params.id }, order: [['rowNumber', 'ASC']], raw: true, transaction });
  }
  createPickupSlotInventoryWarehouses(params = {}, transaction = undefined) {
    return InventoryWarehouse.findAll({ attributes: ['branchId'], where: { id: params.warehouseId, active: true }, raw: true, transaction });
  }
  createPickupSlotInsertFulfillmentPickupSlots(params = {}, transaction = undefined) {
    return insertReturning(FulfillmentPickupSlot, { id: params.id, warehouseId: params.warehouseId, startsAt: params.startsAt, endsAt: params.endsAt, capacity: params.capacity, createdBy: params.actorId }, { transaction }, ['id', 'warehouseId', 'startsAt', 'endsAt', 'capacity', 'active']);
  }
  listPickupSlotsInventoryWarehouses(params = {}, transaction = undefined) {
    return InventoryWarehouse.findAll({ attributes: ['branchId'], where: { id: params.warehouseId, active: true }, raw: true, transaction });
  }
  /** Active pickup slots of a warehouse with booked (non-cancelled) orders and remaining capacity. */
  async listPickupSlotsFulfillmentPickupSlots(params = {}, transaction = undefined) {
    const rows = await FulfillmentPickupSlot.findAll({
      attributes: ['id', 'warehouseId', 'startsAt', 'endsAt', 'capacity', 'active', [fn('COUNT', col('orders.id')), 'bookedCount']],
      include: [{ model: FulfillmentOrder, as: 'orders', attributes: [], required: false, where: { status: { [Op.ne]: 'cancelled' } } }],
      where: {
        warehouseId: params.warehouseId,
        active: true,
        ...(params.from == null ? {} : { startsAt: { [Op.gte]: params.from } }),
        ...(params.to == null ? {} : { endsAt: { [Op.lte]: params.to } })
      },
      group: ['FulfillmentPickupSlot.id'],
      order: [['startsAt', 'ASC']],
      raw: true,
      transaction
    });
    return rows.map((row) => {
      const bookedCount = Number(row.bookedCount);
      return { ...row, bookedCount, availableCapacity: Math.max(row.capacity - bookedCount, 0) };
    });
  }
  /** `column::text = value`, for matching a uuid column against free-text references. */
  idTextEquals(column, value) {
    return Sequelize.where(Sequelize.cast(col(column), 'text'), value);
  }
  /** Branch scope as an array: accepts null, an array, or a PostgreSQL array literal such as '{a,b}'. */
  branchIdList(value) {
    if (value == null) return null;
    if (Array.isArray(value)) return value;
    return String(value).replace(/^\{|\}$/g, '').split(',').map((id) => id.trim()).filter(Boolean);
  }
}
