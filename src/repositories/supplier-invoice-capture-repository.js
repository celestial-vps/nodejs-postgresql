import { col, fn, literal, Op, where } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  PurchaseOrder, PurchaseOrderLine, PurchaseOrderReceipt, PurchaseOrderReceiptLine, SupplierInvoiceCapture, Vendor
} from '../config/models.js';
import { sumOfProducts } from '../utils/decimal.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const MATCHABLE_ORDER_STATUSES = ['ordered', 'partially_received', 'received'];
/** Column scales: ordered_quantity 3, order unit_cost 2, received quantity 3, receipt unit_cost 4; totals are numeric(16,2). */
const TOTAL_SCALE = 2;
const REVIEW_PRIORITY = literal("CASE \"SupplierInvoiceCapture\".\"status\" WHEN 'pending_review' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END");
const groupBy = (rows, key) => rows.reduce((map, row) => map.set(row[key], [...(map.get(row[key]) ?? []), row]), new Map());
/** Data access for supplier invoice captures and the purchase order totals used by the three-way match. */
export class SupplierInvoiceCaptureRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }
  /** Newest first within review priority; the document bytes are not loaded. */
  async list() {
    const rows = await SupplierInvoiceCapture.findAll({
      attributes: { exclude: ['documentData'] }, order: [[REVIEW_PRIORITY, 'ASC'], ['createdAt', 'DESC']], limit: 500
    });
    return rows.map(plain);
  }
  async create(values) {
    return plain(await SupplierInvoiceCapture.create(values));
  }
  findMatchStatus(id) {
    return SupplierInvoiceCapture.findByPk(id, { attributes: ['id', 'matchStatus'] }).then(plain);
  }
  /** Decides a pending capture; returns null when it does not exist or is no longer pending. */
  async decide(id, values) {
    const [, rows] = await SupplierInvoiceCapture.update(values, { where: { id, status: 'pending_review' }, returning: true });
    return rows.length ? plain(rows[0]) : null;
  }
  async exists(id) {
    return (await SupplierInvoiceCapture.count({ where: { id } })) > 0;
  }
  findForUpdate(id, transaction) {
    return SupplierInvoiceCapture.findByPk(id, { attributes: { exclude: ['documentData'] }, lock: transaction.LOCK.UPDATE, transaction }).then(plain);
  }
  async update(id, values, transaction) {
    const [, rows] = await SupplierInvoiceCapture.update(values, { where: { id }, returning: true, transaction });
    return plain(rows[0]);
  }
  findDocument(id) {
    return SupplierInvoiceCapture.findByPk(id, { attributes: ['documentName', 'documentMime', 'documentData'] }).then(plain);
  }

  /**
   * Open purchase orders, newest first, with the vendor name and exact ordered/received totals as numeric(16,2) strings.
   * `supplierName` matches the vendor name case-insensitively; empty means every vendor.
   */
  async listOrdersWithTotals({ supplierName = '', purchaseOrderId, limit = 300, transaction } = {}) {
    const orders = await PurchaseOrder.findAll({
      attributes: ['id', 'status', 'orderDate'],
      where: purchaseOrderId ? { id: purchaseOrderId } : { status: { [Op.in]: MATCHABLE_ORDER_STATUSES } },
      include: [{
        model: Vendor, as: 'vendor', attributes: ['name'], required: true,
        ...(supplierName ? { where: where(fn('lower', col('vendor.name')), supplierName.toLowerCase()) } : {})
      }],
      order: [['orderDate', 'DESC']],
      limit,
      ...(transaction ? { transaction, lock: { level: transaction.LOCK.UPDATE, of: PurchaseOrder } } : {})
    });
    if (!orders.length) return [];
    const orderIds = orders.map((order) => order.id);
    const [lines, receiptLines] = await Promise.all([
      PurchaseOrderLine.findAll({ attributes: ['purchaseOrderId', 'orderedQuantity', 'unitCost'], where: { purchaseOrderId: orderIds }, raw: true, transaction }),
      PurchaseOrderReceiptLine.findAll({
        attributes: ['quantity', 'unitCost'],
        include: [{ model: PurchaseOrderReceipt, as: 'receipt', attributes: ['purchaseOrderId'], required: true, where: { purchaseOrderId: orderIds } }],
        raw: true, transaction
      })
    ]);
    const linesByOrder = groupBy(lines, 'purchaseOrderId');
    const receivedByOrder = groupBy(receiptLines, 'receipt.purchaseOrderId');
    return orders.map((order) => ({
      id: order.id,
      status: order.status,
      orderDate: order.orderDate,
      supplierName: order.vendor.name,
      orderTotal: sumOfProducts((linesByOrder.get(order.id) ?? []).map((line) => [line.orderedQuantity, line.unitCost]), 3, 2, TOTAL_SCALE),
      receivedTotal: sumOfProducts((receivedByOrder.get(order.id) ?? []).map((line) => [line.quantity, line.unitCost]), 3, 4, TOTAL_SCALE)
    }));
  }
}
