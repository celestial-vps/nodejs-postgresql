import { fn, Transaction, col, Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Sale, CashierShift, PosSaleHandoff, InventoryWarehouse, PosSaleInternalNote, User, StoreBranch } from '../config/models.js';
import { updateReturning, insertReturning } from './model-rows.js';
/**
 * SQL of sale-operations-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class SaleOperationsRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Open cashier shifts (with cashier, warehouse and branch) that can receive a sale, optionally only in some branches. */
  null(params = {}, transaction = undefined) {
    const branchWhere = Array.isArray(params.branchIds) ? { id: { [Op.in]: params.branchIds } } : undefined;
    return CashierShift.findAll({
      attributes: [['id', 'shiftId'], ['user_id', 'cashierId'], [col('cashier.name'), 'cashierName'], [col('warehouse.id'), 'warehouseId'],
        [col('warehouse.name'), 'warehouseName'], [col('warehouse->branch.id'), 'branchId'], [col('warehouse->branch.name'), 'branchName'], ['opened_at', 'openedAt']],
      include: [
        { model: User, as: 'cashier', attributes: [], required: true },
        { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
          include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true, ...(branchWhere && { where: branchWhere }) }] }
      ],
      where: { status: 'open' },
      order: [[col('warehouse->branch.name'), 'ASC'], [col('warehouse.name'), 'ASC'], [col('cashier.name'), 'ASC']], raw: true, transaction
    });
  }
  handoffSales(params = {}, transaction = undefined) {
    return Sale.findAll({ attributes: ['id', 'status', ['cashier_shift_id', 'fromShiftId'], 'warehouseId'], where: { id: params.saleId }, lock: true, raw: true, transaction });
  }
  handoffCashierShifts(params = {}, transaction = undefined) {
    return CashierShift.findAll({ attributes: ['userId', 'status'], where: { id: params.fromShiftId }, lock: true, raw: true, transaction });
  }
  handoffCashierShifts2(params = {}, transaction = undefined) {
    return CashierShift.findAll({
      attributes: ['id', 'userId', 'warehouseId', [col('warehouse.branch_id'), 'branchId']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true }],
      where: { id: params.toShiftId, status: 'open' },
      lock: { level: Transaction.LOCK.UPDATE, of: CashierShift },
      raw: true,
      transaction
    });
  }
  /** Resolves to `[[handoff], { rowCount: 1 }]`, the shape of the untyped INSERT ... RETURNING it replaced. */
  async handoffInsertPosSaleHandoffs(params = {}, transaction = undefined) {
    const rows = await insertReturning(PosSaleHandoff, {
      id: params.id, saleId: params.saleId, fromShiftId: params.fromShiftId, toShiftId: params.toShiftId,
      transferredBy: params.actorId, reason: params.reason
    }, { transaction }, ['id', 'saleId', 'fromShiftId', 'toShiftId', 'transferredBy', 'reason', 'status', 'transferredAt']);
    return [rows, { rowCount: rows.length }];
  }
  /** The handoff with its sale and target shift, locking all three rows (FOR UPDATE) for the decision. */
  async decideHandoff(params = {}, transaction = undefined) {
    const lock = transaction?.LOCK?.UPDATE ?? true;
    const handoff = await PosSaleHandoff.findOne({
      attributes: ['id', 'saleId', 'fromShiftId', 'toShiftId', 'status'], where: { id: params.handoffId }, lock, raw: true, transaction
    });
    if (!handoff) return [];
    const sale = await Sale.findOne({ attributes: ['status', 'cashierShiftId'], where: { id: handoff.saleId }, lock, raw: true, transaction });
    const target = await CashierShift.findOne({ attributes: ['userId', 'status', 'warehouseId'], where: { id: handoff.toShiftId }, lock, raw: true, transaction });
    const warehouse = target && await InventoryWarehouse.findOne({ attributes: ['branchId'], where: { id: target.warehouseId }, raw: true, transaction });
    if (!sale || !target || !warehouse) return [];
    return [{
      ...handoff, saleStatus: sale.status, currentShiftId: sale.cashierShiftId, targetUserId: target.userId, targetShiftStatus: target.status,
      branchId: warehouse.branchId
    }];
  }
  statementUpdateSales(params = {}, transaction = undefined) {
    return Sale.update({ cashierShiftId: params.toShiftId }, { where: { id: params.saleId }, transaction });
  }
  statementUpdatePosSaleHandoffs(params = {}, transaction = undefined) {
    return updateReturning(PosSaleHandoff, { status: params.decision, decidedBy: params.actorId, decidedAt: fn('now'), decisionNote: params.decisionNote }, { where: { id: params.handoffId }, transaction }, ['id', 'saleId', 'status', 'decidedBy', 'decidedAt', 'decisionNote']);
  }
  /** Handoffs of the sale, newest first, with the cashiers involved; only those whose target shift is in `branchIds`. */
  handoffHistory(params = {}, transaction = undefined) {
    const branchWhere = Array.isArray(params.branchIds) ? { branchId: { [Op.in]: params.branchIds } } : undefined;
    return PosSaleHandoff.findAll({
      attributes: ['id', 'saleId', 'fromShiftId', [col('fromShift->cashier.name'), 'fromCashier'], 'toShiftId', [col('toShift.user_id'), 'toCashierId'],
        [col('toShift->cashier.name'), 'toCashier'], 'transferredBy', [col('transferrer.name'), 'transferredByName'], 'reason', 'status', 'decidedBy',
        [col('decider.name'), 'decidedByName'], 'decidedAt', 'decisionNote', 'transferredAt'],
      include: [
        { model: CashierShift, as: 'fromShift', attributes: [], required: false, include: [{ model: User, as: 'cashier', attributes: [], required: false }] },
        { model: CashierShift, as: 'toShift', attributes: [], required: true, include: [
          { model: User, as: 'cashier', attributes: [], required: true },
          { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, ...(branchWhere && { where: branchWhere }) }
        ] },
        { model: User, as: 'transferrer', attributes: [], required: true },
        { model: User, as: 'decider', attributes: [], required: false }
      ],
      where: { saleId: params.saleId }, order: [['transferredAt', 'DESC']], raw: true, transaction
    });
  }
  /** Pending handoffs addressed to the user's shifts, oldest first. */
  pendingHandoffs(params = {}, transaction = undefined) {
    const branchWhere = Array.isArray(params.branchIds) ? { branchId: { [Op.in]: params.branchIds } } : undefined;
    return PosSaleHandoff.findAll({
      attributes: ['id', 'saleId', [col('sale.total'), 'total'], [col('sale.created_at'), 'saleCreatedAt'], 'reason', ['transferred_at', 'requestedAt'], 'fromShiftId',
        [col('fromShift->cashier.name'), 'fromCashier'], [col('toShift->cashier.name'), 'toCashier'], [col('toShift->warehouse.name'), 'warehouseName']],
      include: [
        { model: Sale, as: 'sale', attributes: [], required: true },
        { model: CashierShift, as: 'toShift', attributes: [], required: true, where: { userId: params.userId }, include: [
          { model: User, as: 'cashier', attributes: [], required: true },
          { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, ...(branchWhere && { where: branchWhere }) }
        ] },
        { model: CashierShift, as: 'fromShift', attributes: [], required: false, include: [{ model: User, as: 'cashier', attributes: [], required: false }] }
      ],
      where: { status: 'pending' }, order: [['transferredAt', 'ASC']], raw: true, transaction
    });
  }
  /** Adds an internal note to an existing sale; `[]` when the sale does not exist. */
  async addNote(params = {}, transaction = undefined) {
    const sale = await Sale.findOne({ attributes: ['id'], where: { id: params.saleId }, raw: true, transaction });
    if (!sale) return [];
    return insertReturning(PosSaleInternalNote, { id: params.id, saleId: sale.id, note: params.note, createdBy: params.actorId },
      { transaction }, ['id', 'saleId', 'note', 'createdBy', 'createdAt']);
  }
  listNotes(params = {}, transaction = undefined) {
    return PosSaleInternalNote.findAll({
      attributes: ['id', 'saleId', 'note', 'createdBy', [col('author.name'), 'createdByName'], 'createdAt'],
      include: [{ model: User, as: 'author', attributes: [], required: true }],
      where: { saleId: params.saleId },
      order: [['createdAt', 'ASC'], ['id', 'ASC']],
      raw: true,
      transaction
    });
  }
}
