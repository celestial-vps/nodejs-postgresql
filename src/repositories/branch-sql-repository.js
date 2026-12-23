import { Op, cast, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchOperatingExpense, InventoryApproval, InventoryBalance, InventoryLocation, InventoryWarehouse, PurchaseOrder, Sale } from '../config/models.js';

/** `COALESCE(expression, 0)::numeric(precision)::text`. */
const asText = (expression, precision) => cast(cast(fn('COALESCE', expression, 0), `numeric(${precision})`), 'text');
const toCount = (row, ...keys) => ({ ...row, ...Object.fromEntries(keys.map((key) => [key, Number(row[key])])) });
/** `CAST(value AS date)` of a date-only parameter, escaped. */
const sqlDate = (value) => `CAST(${sequelize.escape(value)} AS date)`;

/**
 * Data access for the branch dashboard (branch-service.js): per-branch sales, purchasing, stock, expense and approval
 * figures for the given branches and period.
 */
export class BranchSqlRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Finished and voided sales per branch in the period with the average checkout time in minutes. */
  statementSales(params = {}, transaction = undefined) {
    const timed = `"Sale"."status" IN ('done', 'voided') AND "Sale"."finished_at" IS NOT NULL`;
    return Sale.findAll({
      attributes: [[col('warehouse.branch_id'), 'branchId'], [literal(`count(*) FILTER (WHERE "Sale"."status" = 'done')`), 'saleCount'],
        [asText(literal(`sum("Sale"."total") FILTER (WHERE "Sale"."status" = 'done')`), '18,2'), 'salesTotal'],
        [literal(`count(*) FILTER (WHERE "Sale"."status" = 'voided')`), 'voidedCount'],
        [literal(`count(*) FILTER (WHERE ${timed})`), 'timedTransactionCount'],
        [cast(cast(literal(`avg(EXTRACT(EPOCH FROM ("Sale"."finished_at" - "Sale"."created_at")) / 60) FILTER (WHERE ${timed})`), 'numeric(12,2)'), 'text'),
          'averageTransactionMinutes']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: params.branchIds } } }],
      where: { createdAt: { [Op.gte]: literal(sqlDate(params.from)), [Op.lt]: literal(`${sqlDate(params.to)} + INTERVAL '1 day'`) } },
      group: [col('warehouse.branch_id')], raw: true, transaction
    }).then((rows) => rows.map((row) => toCount(row, 'saleCount', 'voidedCount', 'timedTransactionCount')));
  }
  /** Purchase orders still open per branch, ordered in the period. */
  statementPurchaseOrders(params = {}, transaction = undefined) {
    return PurchaseOrder.findAll({
      attributes: [[col('warehouse.branch_id'), 'branchId'], [fn('COUNT', col('PurchaseOrder.id')), 'openPurchaseOrders']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: params.branchIds } } }],
      where: { status: { [Op.in]: ['draft', 'ordered', 'partially_received'] }, orderDate: { [Op.between]: [params.from, params.to] } },
      group: [col('warehouse.branch_id')], raw: true, transaction
    }).then((rows) => rows.map((row) => toCount(row, 'openPurchaseOrders')));
  }
  /** Stock lines, available units and their value per branch. */
  statementInventoryBalances(params = {}, transaction = undefined) {
    return InventoryBalance.findAll({
      attributes: [[col('location->warehouse.branch_id'), 'branchId'], [fn('COUNT', col('InventoryBalance.id')), 'stockLines'],
        [asText(fn('SUM', literal('"InventoryBalance"."on_hand" - "InventoryBalance"."reserved"')), '18,3'), 'availableUnits'],
        [asText(fn('SUM', literal('("InventoryBalance"."on_hand" - "InventoryBalance"."reserved") * "InventoryBalance"."average_cost"')), '18,2'), 'inventoryValue']],
      include: [{
        model: InventoryLocation, as: 'location', attributes: [], required: true,
        include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: params.branchIds } } }]
      }],
      group: [col('location->warehouse.branch_id')], raw: true, transaction
    }).then((rows) => rows.map((row) => toCount(row, 'stockLines')));
  }
  statementBranchOperatingExpenses(params = {}, transaction = undefined) {
    return BranchOperatingExpense.findAll({
      attributes: ['branchId', [asText(fn('SUM', col('amount')), '18,2'), 'operatingExpenses']],
      where: { expenseDate: { [Op.between]: [params.from, params.to] }, branchId: { [Op.in]: params.branchIds } },
      group: [col('branch_id')], raw: true, transaction
    });
  }
  statementInventoryApprovals(params = {}, transaction = undefined) {
    return InventoryApproval.findAll({
      attributes: ['branchId', [fn('COUNT', col('id')), 'pendingApprovals']],
      where: { status: 'pending', branchId: { [Op.in]: params.branchIds } }, group: [col('branch_id')], raw: true, transaction
    }).then((rows) => rows.map((row) => toCount(row, 'pendingApprovals')));
  }
}
