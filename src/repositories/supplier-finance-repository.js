import { Op, fn, col, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Vendor, SupplierStatementReconciliationLine, AccountingOpenItem, SupplierPaymentBatch, SupplierPaymentBatchLine, SupplierStatementReconciliation } from '../config/models.js';
import { updateReturning, pickColumns } from './model-rows.js';
/**
 * SQL of supplier-finance-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class SupplierFinanceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  previewStatementVendors(params = {}, transaction = undefined) {
    return Vendor.findAll({ attributes: ['id'], where: { id: params.vendorId }, raw: true, transaction });
  }
  /** The vendor's payables whose reference matches one of the (lowercase) statement references, newest first. */
  previewStatementAccountingOpenItems(params = {}, transaction = undefined) {
    return AccountingOpenItem.findAll({
      attributes: pickColumns(AccountingOpenItem, ['id', 'reference', 'total', 'settled_amount', 'status']),
      where: { kind: 'payable', vendorId: params.vendorId, [Op.and]: [sqlWhere(fn('lower', col('reference')), { [Op.in]: params.references })] },
      order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  async reconcileStatement(params = {}, transaction = undefined) {
    await SupplierStatementReconciliation.create({
      id: params.id, vendorId: params.vendorId, statementReference: params.reference, statementDate: params.date, lineCount: params.lineCount,
      matchedCount: params.matched, discrepancyCount: params.discrepancies, createdBy: params.createdBy
    }, { transaction });
    return [[], { rowCount: 1 }];
  }
  statementInsertSupplierStatementReconciliationLines(params = {}, transaction = undefined) {
    return SupplierStatementReconciliationLine.create({ id: params.id, reconciliationId: params.parent, invoiceReference: params.reference, statementAmount: params.statement, openItemId: params.openItem, systemAmount: params.system, variance: params.variance, result: params.result }, { transaction });
  }
  listReconciliations(params = {}, transaction = undefined) {
    return SupplierStatementReconciliation.findAll({
      attributes: ['id', 'vendorId', [col('vendor.name'), 'vendorName'], 'statementReference', 'statementDate', 'lineCount', 'matchedCount', 'discrepancyCount', 'status', 'createdAt'],
      include: [{ model: Vendor, as: 'vendor', attributes: [], required: true }],
      order: [['createdAt', 'DESC']], limit: params.limit, raw: true, transaction
    });
  }
  createPaymentBatchAccountingOpenItems(params = {}, transaction = undefined) {
    return AccountingOpenItem.findAll({ attributes: ['id', ['vendor_id', 'vendor_id'], 'reference', 'total', ['settled_amount', 'settled_amount'], ['due_date', 'due_date']], where: { id: params.ids, kind: 'payable', status: { [Op.ne]: 'paid' } }, order: [['id', 'ASC']], lock: true, raw: true, transaction });
  }
  createPaymentBatchInsertSupplierPaymentBatches(params = {}, transaction = undefined) {
    return SupplierPaymentBatch.create({ id: params.id, batchReference: params.reference, paymentDate: params.date, itemCount: params.count, grossTotal: params.gross, discountTotal: params.discount, netTotal: params.net, cashAvailable: params.cash, createdBy: params.createdBy }, { transaction });
  }
  statementInsertSupplierPaymentBatchLines(params = {}, transaction = undefined) {
    return SupplierPaymentBatchLine.create({ id: params.id, batchId: params.batch, openItemId: params.openItem, vendorId: params.vendor, reference: params.reference, grossAmount: params.gross, discountPercent: params.percent, discountDeadline: params.deadline, discountAmount: params.discount, netAmount: params.net }, { transaction });
  }
  reviewPaymentBatch(params = {}, transaction = undefined) {
    return updateReturning(SupplierPaymentBatch, { status: 'reviewed', reviewedBy: params.userId, reviewedAt: fn('now') }, { where: { id: params.id, status: 'draft' }, transaction }, ['id', 'batchReference', 'paymentDate', 'status', 'itemCount', 'grossTotal', 'discountTotal', 'netTotal', 'cashAvailable', 'reviewedAt']);
  }
}
