import { Op, cast, col, fn, literal, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  AccountingJournal, AccountingJournalLine, CashierShift, InventoryWarehouse, PosPromotion, Product, Sale, SaleExchange, SaleItem, SaleReturn,
  SaleReturnLine, SaleVoidRequest, StoreBranch
} from '../config/models.js';
import { compareDecimals, roundDecimal, sumDecimals } from './model-rows.js';

/** Exact sum of numeric strings or numbers of any scale (the result keeps the largest scale). */
function sumExact(values) {
  const texts = values.map((value) => String(value ?? 0));
  const scale = Math.max(0, ...texts.map((text) => (text.split('.')[1] ?? '').length));
  return sumDecimals(texts, scale);
}

/** `created_at` (or another column) in [start, end), the analytics window. */
const inWindow = (params) => ({ [Op.gte]: params.start, [Op.lt]: params.end });
/** Optional warehouse filter on a sale (`warehouseId` null means every warehouse). */
const warehouseFilter = (params) => (params.warehouseId == null ? {} : { warehouseId: params.warehouseId });
/** `SUM(expression)::numeric(14,2)`. */
const money = (expression, scale = '14,2') => cast(fn('SUM', literal(expression)), `numeric(${scale})`);
const moneyOrZero = (expression, scale = '14,2') => cast(fn('COALESCE', fn('SUM', literal(expression)), 0), `numeric(${scale})`);
const toInteger = (row, ...keys) => ({ ...row, ...Object.fromEntries(keys.map((key) => [key, row[key] == null ? row[key] : Number(row[key])])) });

/** Net revenue of a sale line: the line total less its share of the sale discount. */
const NET_REVENUE = `"SaleItem"."line_total" - CASE WHEN "Sale"."subtotal" > 0
  THEN "Sale"."discount_amount" * "SaleItem"."line_total" / "Sale"."subtotal" ELSE 0 END`;
const COST = '"SaleItem"."cost_price" * "SaleItem"."quantity"';
/** Sale lines of finished sales in the window, with the sale's warehouse branch (LEFT JOINs) for grouping. */
function doneSaleWithBranch(params) {
  return {
    model: Sale, attributes: [], required: true,
    where: { status: 'done', createdAt: inWindow(params), ...warehouseFilter(params) },
    include: [{
      model: InventoryWarehouse, as: 'warehouse', attributes: [], required: false,
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: false }]
    }]
  };
}

/**
 * Data access for pos-extended-service.js (shift cash totals and POS analytics). Methods are named after the service
 * method that uses them and return the row shapes the service reads.
 */
export class PosExtendedRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Cash taken in the shift's finished sales: cash sales in full plus the cash tenders of mixed payments. */
  async statementJsonbArrayElements(params = {}, transaction = undefined) {
    const sales = await Sale.findAll({
      attributes: ['paymentMethod', 'total', 'paymentBreakdown'], where: { cashierShiftId: params.shiftId, status: 'done' }, raw: true, transaction
    });
    const cash = sales.flatMap((sale) => {
      if (sale.paymentMethod === 'cash') return [sale.total];
      if (sale.paymentMethod !== 'mixed') return [];
      return (Array.isArray(sale.paymentBreakdown) ? sale.paymentBreakdown : [])
        .filter((tender) => tender?.method === 'cash').map((tender) => tender.amount ?? 0);
    });
    return [{ total: roundDecimal(sumExact(cash), 2) }];
  }
  /** Cash refunded by returns of the shift's sales, as `[{ total }]`. */
  statementSaleReturns(params = {}, transaction = undefined) {
    return SaleReturn.findAll({
      attributes: [[moneyOrZero('"SaleReturn"."refund_amount"', '12,2'), 'total']],
      include: [{ model: Sale, as: 'sale', attributes: [], required: true, where: { cashierShiftId: params.shiftId } }],
      where: { refundPaymentMethod: 'cash' }, raw: true, transaction
    });
  }
  /** Sales of the window per status, payment method and channel, with the tender split. */
  getAnalyticsSales(params = {}, transaction = undefined) {
    const where = { createdAt: inWindow(params), ...warehouseFilter(params) };
    if (params.cashierId != null) where.userId = params.cashierId;
    return Sale.findAll({
      attributes: ['status', 'paymentMethod', 'channel', [fn('COUNT', col('id')), 'transactions'],
        [moneyOrZero('"total"'), 'total'], [moneyOrZero('"total" - "gift_card_amount" - "store_credit_amount"'), 'externalTender'],
        [moneyOrZero('"gift_card_amount"'), 'giftCardTender'], [moneyOrZero('"store_credit_amount"'), 'storeCreditTender']],
      where, group: [col('status'), col('payment_method'), col('channel')], raw: true, transaction
    }).then((rows) => rows.map((row) => toInteger(row, 'transactions')));
  }
  /** Top 10 products of finished sales by units, then revenue. */
  getAnalyticsSaleItems(params = {}, transaction = undefined) {
    const saleWhere = { status: 'done', createdAt: inWindow(params), ...warehouseFilter(params) };
    if (params.cashierId != null) saleWhere.userId = params.cashierId;
    const quantity = fn('SUM', col('SaleItem.quantity'));
    const revenue = fn('SUM', col('SaleItem.line_total'));
    return SaleItem.findAll({
      attributes: ['productName', 'sku', [cast(quantity, 'integer'), 'quantity'], [cast(revenue, 'numeric(14,2)'), 'revenue']],
      include: [{ model: Sale, attributes: [], required: true, where: saleWhere }],
      group: [col('SaleItem.product_name'), col('SaleItem.sku')],
      order: [[quantity, 'DESC'], [revenue, 'DESC']], limit: 10, subQuery: false, raw: true, transaction
    });
  }
  /** Top 20 product pairs bought in the same finished sale, by number of baskets then paired units. */
  getAnalyticsSales2(params = {}, transaction = undefined) {
    const saleWhere = { status: 'done', createdAt: inWindow(params), ...warehouseFilter(params) };
    if (params.cashierId != null) saleWhere.userId = params.cashierId;
    const baskets = fn('COUNT', fn('DISTINCT', col('Sale.id')));
    const pairedUnits = cast(fn('SUM', fn('LEAST', col('SaleItem.quantity'), col('basketItems.quantity'))), 'integer');
    return SaleItem.findAll({
      attributes: [['product_name', 'firstProductName'], ['sku', 'firstSku'], [col('basketItems.product_name'), 'secondProductName'],
        [col('basketItems.sku'), 'secondSku'], [cast(baskets, 'integer'), 'basketCount'], [pairedUnits, 'pairedUnits']],
      include: [
        { model: Sale, attributes: [], required: true, where: saleWhere },
        { model: SaleItem, as: 'basketItems', attributes: [], required: true, where: { productId: { [Op.ne]: null, [Op.gt]: col('SaleItem.product_id') } } }
      ],
      where: { productId: { [Op.ne]: null } },
      group: [col('SaleItem.product_id'), col('SaleItem.product_name'), col('SaleItem.sku'),
        col('basketItems.product_id'), col('basketItems.product_name'), col('basketItems.sku')],
      order: [[baskets, 'DESC'], [literal('"pairedUnits"'), 'DESC']], limit: 20, subQuery: false, raw: true, transaction
    });
  }
  /** Approved voids per ISO weekday and hour of the decision, most frequent first (top 20). */
  getAnalyticsRequest(params = {}, transaction = undefined) {
    const dayOfWeek = literal('EXTRACT(ISODOW FROM "SaleVoidRequest"."decision_at")');
    const hour = literal('EXTRACT(HOUR FROM "SaleVoidRequest"."decision_at")');
    const where = { status: 'approved', decisionAt: inWindow(params) };
    if (params.cashierId != null) where.requestedBy = params.cashierId;
    return SaleVoidRequest.findAll({
      attributes: [[cast(dayOfWeek, 'integer'), 'dayOfWeek'], [cast(hour, 'integer'), 'hour'], [cast(fn('COUNT', col('SaleVoidRequest.id')), 'integer'), 'transactions'],
        [moneyOrZero('"sale"."total"'), 'voidedValue']],
      include: [{ model: Sale, as: 'sale', attributes: [], required: true, where: warehouseFilter(params) }],
      where, group: [dayOfWeek, hour],
      order: [[literal('"transactions"'), 'DESC'], [literal('"voidedValue"'), 'DESC']], limit: 20, raw: true, transaction
    });
  }
  /** Net revenue, cost and gross profit of finished sales per branch and product category. */
  getProfitabilityAnalyticsSaleItems(params = {}, transaction = undefined) {
    const branch = fn('COALESCE', col('Sale->warehouse->branch.name'), 'Unassigned');
    const category = fn('COALESCE', col('product.category'), 'Uncategorized');
    return SaleItem.findAll({
      attributes: [[branch, 'branch_name'], [category, 'category'], [money(NET_REVENUE), 'net_revenue'], [money(COST), 'cost_of_goods'],
        [money(`${NET_REVENUE} - ${COST}`), 'gross_profit'], [cast(fn('SUM', col('SaleItem.quantity')), 'integer'), 'units_sold']],
      include: [doneSaleWithBranch(params), { model: Product, as: 'product', attributes: [], required: false }],
      group: [branch, category], order: [[fn('SUM', literal(`"SaleItem"."line_total" - ${COST}`)), 'DESC']], raw: true, transaction
    });
  }
  /** Top 100 products of finished sales per branch by gross profit. */
  getProfitabilityAnalyticsSaleItems2(params = {}, transaction = undefined) {
    const branch = fn('COALESCE', col('Sale->warehouse->branch.name'), 'Unassigned');
    return SaleItem.findAll({
      attributes: [[branch, 'branch_name'], ['product_name', 'product_name'], 'sku', [cast(fn('SUM', col('SaleItem.quantity')), 'integer'), 'units_sold'],
        [money(NET_REVENUE), 'net_revenue'], [money(COST), 'cost_of_goods'], [money(`${NET_REVENUE} - ${COST}`), 'gross_profit']],
      include: [doneSaleWithBranch(params)],
      group: [branch, col('SaleItem.product_name'), col('SaleItem.sku')],
      order: [[fn('SUM', literal(`"SaleItem"."line_total" - ${COST}`)), 'DESC']], limit: 100, subQuery: false, raw: true, transaction
    });
  }
  /** Finished sales per branch and promotion (the line's promotion, else the sale's). */
  getProfitabilityAnalyticsSales(params = {}, transaction = undefined) {
    const branch = fn('COALESCE', col('Sale->warehouse->branch.name'), 'Unassigned');
    const promotion = fn('COALESCE', col('promotion.name'), 'No promotion');
    return SaleItem.findAll({
      attributes: [[branch, 'branch_name'], [promotion, 'promotion_name'], [cast(fn('COUNT', fn('DISTINCT', col('Sale.id'))), 'integer'), 'transactions'],
        [money(NET_REVENUE), 'gross_revenue'], [money(COST), 'cost_of_goods'], [money(`${NET_REVENUE} - ${COST}`), 'gross_profit']],
      include: [
        doneSaleWithBranch(params),
        {
          model: PosPromotion, as: 'promotion', attributes: [], required: false,
          on: sqlWhere(col('promotion.id'), Op.eq, fn('COALESCE', col('SaleItem.promotion_id'), col('Sale.promotion_id')))
        }
      ],
      group: [branch, promotion], order: [[fn('SUM', literal(`"SaleItem"."line_total" - ${COST}`)), 'DESC']], raw: true, transaction
    });
  }
  /** Returns of the window per branch, reason and category: reversed revenue, returned and restocked cost. */
  getProfitabilityAnalyticsSaleReturns(params = {}, transaction = undefined) {
    const branch = fn('COALESCE', col('saleReturn->sale->warehouse->branch.name'), 'Unassigned');
    const category = fn('COALESCE', col('saleItem->product.category'), 'Uncategorized');
    const revenue = fn('SUM', col('SaleReturnLine.revenue_amount'));
    return SaleReturnLine.findAll({
      attributes: [[branch, 'branch_name'], [col('saleReturn.reason'), 'reason'], [category, 'category'],
        [cast(fn('COUNT', fn('DISTINCT', col('saleReturn.id'))), 'integer'), 'returns'], [cast(revenue, 'numeric(14,2)'), 'revenue_reversed'],
        [money('"SaleReturnLine"."cost_amount"'), 'cost_returned'],
        [money('CASE WHEN "SaleReturnLine"."restocked" THEN "SaleReturnLine"."cost_amount" ELSE 0 END'), 'restocked_cost']],
      include: [
        {
          model: SaleReturn, as: 'saleReturn', attributes: [], required: true, where: { createdAt: inWindow(params) },
          include: [{
            model: Sale, as: 'sale', attributes: [], required: true, where: warehouseFilter(params),
            include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: false, include: [{ model: StoreBranch, as: 'branch', attributes: [], required: false }] }]
          }]
        },
        { model: SaleItem, as: 'saleItem', attributes: [], required: true, include: [{ model: Product, as: 'product', attributes: [], required: false }] }
      ],
      group: [branch, col('saleReturn.reason'), category], order: [[revenue, 'DESC']], raw: true, transaction
    });
  }
  /**
   * Exchanges of the window per category: revenue and cost of the returned lines and of the replacement sale lines,
   * with the number of exchanges touching the category; largest returned + replacement revenue first.
   */
  async getProfitabilityAnalyticsSaleExchanges(params = {}, transaction = undefined) {
    const where = { createdAt: inWindow(params) };
    const sourceSale = { model: Sale, as: 'sourceSale', attributes: [], required: true, where: warehouseFilter(params) };
    const product = { model: Product, as: 'product', attributes: [], required: false };
    const returnedCategory = fn('COALESCE', col('saleReturn->lines->saleItem->product.category'), 'Uncategorized');
    const returned = await SaleExchange.findAll({
      attributes: ['id', [returnedCategory, 'category'], [fn('SUM', col('saleReturn->lines.revenue_amount')), 'revenue'],
        [fn('SUM', col('saleReturn->lines.cost_amount')), 'cost']],
      include: [sourceSale, {
        model: SaleReturn, as: 'saleReturn', attributes: [], required: true,
        include: [{ model: SaleReturnLine, as: 'lines', attributes: [], required: true, include: [{ model: SaleItem, as: 'saleItem', attributes: [], required: true, include: [product] }] }]
      }],
      where, group: [col('SaleExchange.id'), returnedCategory], subQuery: false, raw: true, transaction
    });
    const replacementCategory = fn('COALESCE', col('replacementSale->items->product.category'), 'Uncategorized');
    const replacements = await SaleExchange.findAll({
      attributes: ['id', [replacementCategory, 'category'], [fn('SUM', col('replacementSale->items.line_total')), 'revenue'],
        [fn('SUM', literal('"replacementSale->items"."cost_price" * "replacementSale->items"."quantity"')), 'cost']],
      include: [sourceSale, {
        model: Sale, as: 'replacementSale', attributes: [], required: true,
        include: [{ model: SaleItem, as: 'items', attributes: [], required: true, include: [product] }]
      }],
      where, group: [col('SaleExchange.id'), replacementCategory], subQuery: false, raw: true, transaction
    });
    const categories = new Map();
    const entry = (category) => {
      if (!categories.has(category)) categories.set(category, { category, exchanges: new Set(), returned_revenue: [], returned_cost: [], replacement_revenue: [], replacement_cost: [] });
      return categories.get(category);
    };
    for (const leg of returned) {
      const row = entry(leg.category);
      row.exchanges.add(leg.id);
      row.returned_revenue.push(leg.revenue);
      row.returned_cost.push(leg.cost);
    }
    for (const leg of replacements) {
      const row = entry(leg.category);
      row.exchanges.add(leg.id);
      row.replacement_revenue.push(leg.revenue);
      row.replacement_cost.push(leg.cost);
    }
    const total = (values) => roundDecimal(sumExact(values), 2);
    return [...categories.values()].map((row) => ({
      category: row.category, exchanges: row.exchanges.size,
      returned_revenue: total(row.returned_revenue), returned_cost: total(row.returned_cost),
      replacement_revenue: total(row.replacement_revenue), replacement_cost: total(row.replacement_cost)
    })).sort((a, b) => compareDecimals(sumExact([b.returned_revenue, b.replacement_revenue]), sumExact([a.returned_revenue, a.replacement_revenue])));
  }
  /**
   * Shifts closed in the window with their finished sales and how many of them have no POS journal or an unbalanced
   * one (counted per sale and journal, like the joined report); latest closed first.
   */
  async getProfitabilityAnalyticsCashierShifts(params = {}, transaction = undefined) {
    const shifts = await CashierShift.findAll({
      attributes: [['id', 'shift_id'], ['user_id', 'user_id'], ['warehouse_id', 'warehouse_id'], ['opened_at', 'opened_at'], ['closed_at', 'closed_at']],
      where: { closedAt: inWindow(params), ...warehouseFilter(params) }, order: [['closedAt', 'DESC']], raw: true, transaction
    });
    if (!shifts.length) return [];
    const sales = await Sale.findAll({
      attributes: ['id', 'cashierShiftId', 'total'], where: { cashierShiftId: { [Op.in]: shifts.map((shift) => shift.shift_id) }, status: 'done' }, raw: true, transaction
    });
    const journals = sales.length ? await AccountingJournal.findAll({
      attributes: ['id', 'sourceId'], where: { sourceType: 'pos_sale', sourceId: { [Op.in]: sales.map((sale) => sale.id) } }, raw: true, transaction
    }) : [];
    const totals = journals.length ? await AccountingJournalLine.findAll({
      attributes: ['journalId', [fn('SUM', col('debit')), 'debits'], [fn('SUM', col('credit')), 'credits']],
      where: { journalId: { [Op.in]: journals.map((journal) => journal.id) } }, group: [col('journal_id')], raw: true, transaction
    }) : [];
    const totalsByJournal = new Map(totals.map((row) => [row.journalId, row]));
    return shifts.map((shift) => {
      const rows = sales.filter((sale) => sale.cashierShiftId === shift.shift_id).flatMap((sale) => {
        const own = journals.filter((journal) => journal.sourceId === sale.id);
        return own.length ? own.map((journal) => ({ sale, journal })) : [{ sale, journal: null }];
      });
      const balanced = (journal) => {
        const total = totalsByJournal.get(journal.id);
        return compareDecimals(total?.debits ?? '0', total?.credits ?? '0') === 0;
      };
      return {
        ...shift, completed_sales: rows.length, sales_total: roundDecimal(sumExact(rows.map((row) => row.sale.total)), 2),
        missing_journals: rows.filter((row) => !row.journal).length,
        unbalanced_journals: rows.filter((row) => row.journal && !balanced(row.journal)).length
      };
    });
  }
}
