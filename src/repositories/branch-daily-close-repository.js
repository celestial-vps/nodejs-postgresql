import { Op, cast, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { CashierShift, InventoryWarehouse, PosCashHandoff, Sale } from '../config/models.js';
import { decimalSubtract, roundDecimal, sumNumeric } from './model-rows.js';

/** `CAST(value AS date)` of the business date, escaped. */
const sqlDate = (value) => `CAST(${sequelize.escape(value)} AS date)`;
const money = (values) => roundDecimal(sumNumeric(values), 2);

/** Data access for branch-daily-close-service.js: the checks shown before a branch day is closed. */
export class BranchDailyCloseRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Sales of the branch on the business date: counts per status, finished sales total, and its cash and non-cash
   * parts (cash sales, plus the cash tenders of mixed payments). One row.
   */
  async aggregateCloseChecksJsonbArrayElements(params = {}, transaction = undefined) {
    const sales = await Sale.findAll({
      attributes: ['status', 'total', 'paymentMethod', 'paymentBreakdown'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: params.branchId } }],
      where: { createdAt: { [Op.gte]: literal(sqlDate(params.businessDate)), [Op.lt]: literal(`${sqlDate(params.businessDate)} + INTERVAL '1 day'`) } },
      raw: true, transaction
    });
    const cashTenders = (sale) => sumNumeric((Array.isArray(sale.paymentBreakdown) ? sale.paymentBreakdown : [])
      .filter((tender) => tender?.method === 'cash').map((tender) => tender.amount ?? 0));
    const done = sales.filter((sale) => sale.status === 'done');
    const cash = done.map((sale) => (sale.paymentMethod === 'cash' ? sale.total : sale.paymentMethod === 'mixed' ? cashTenders(sale) : '0'));
    const nonCash = done.map((sale) => (sale.paymentMethod === 'mixed' ? decimalSubtract(sale.total, cashTenders(sale)) : sale.paymentMethod === 'cash' ? '0' : sale.total));
    const count = (status) => sales.filter((sale) => sale.status === status).length;
    return [{
      completedTransactions: done.length, waitingTransactions: count('waiting'), failedTransactions: count('failed'),
      salesTotal: money(done.map((sale) => sale.total)), cashSalesTotal: money(cash), nonCashSalesTotal: money(nonCash)
    }];
  }
  /** Open shifts of the branch, and the cash figures of the shifts closed that were opened on the business date. One row. */
  aggregateCloseChecksCashierShifts(params = {}, transaction = undefined) {
    const day = `"CashierShift"."opened_at" >= ${sqlDate(params.businessDate)} AND "CashierShift"."opened_at" < ${sqlDate(params.businessDate)} + INTERVAL '1 day'`;
    const closedToday = `"CashierShift"."status" = 'closed' AND ${day}`;
    const total = (column) => cast(cast(fn('COALESCE', literal(`sum("CashierShift"."${column}") FILTER (WHERE ${closedToday})`), 0), 'numeric(18,2)'), 'text');
    return CashierShift.findAll({
      attributes: [[cast(literal(`count(*) FILTER (WHERE "CashierShift"."status" = 'open')`), 'integer'), 'openShifts'],
        [cast(literal(`count(*) FILTER (WHERE ${closedToday})`), 'integer'), 'closedShifts'],
        [total('expected_cash'), 'expectedCash'], [total('counted_cash'), 'countedCash'], [total('cash_difference'), 'cashDifference']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: params.branchId } }],
      raw: true, transaction
    });
  }
  /** Cash handoffs of the branch still pending at the end of the business date. One row. */
  async aggregateCloseChecksPosCashHandoffs(params = {}, transaction = undefined) {
    const where = { branchId: params.branchId, status: 'pending', createdAt: { [Op.lt]: literal(`${sqlDate(params.businessDate)} + INTERVAL '1 day'`) } };
    const [row] = await PosCashHandoff.findAll({
      attributes: [[fn('COUNT', col('id')), 'pendingHandoffs'], [cast(cast(fn('COALESCE', fn('SUM', col('amount')), 0), 'numeric(18,2)'), 'text'), 'pendingHandoffAmount']],
      where, raw: true, transaction
    });
    return [{ ...row, pendingHandoffs: Number(row.pendingHandoffs) }];
  }
}
