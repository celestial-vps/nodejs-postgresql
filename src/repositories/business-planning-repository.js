import { Op, cast, col, fn, literal, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BusinessPlanningScenario, InventoryWarehouse, Product, Sale, SaleItem, StoreBranch } from '../config/models.js';
import { columnAttributes } from './model-rows.js';

const SCENARIO_ATTRIBUTES = ['id', 'name', 'branchId', 'baselineMonths', 'projectionMonths', 'periodStart', 'assumptions', 'baseline', 'projections',
  'snapshot', 'riskSummary', 'reviewDueAt', 'lastReviewedAt', 'reviewNote', 'plannedOpeningDate', 'actualOpeningDate', 'openingStage',
  'actualStartupCapital', 'createdAt'];
const REVIEW_OVERDUE = 'ASSUMPTIONS_REVIEW_OVERDUE';

/** `branchIds` null means every branch; a list limits `attribute` to those branches. */
const branchScope = (attribute, branchIds) => (Array.isArray(branchIds) ? { [attribute]: { [Op.in]: branchIds } } : {});
const money = (expression) => cast(fn('SUM', literal(expression)), 'numeric(16,2)');
const moneyOrZero = (expression) => cast(fn('COALESCE', fn('SUM', literal(expression)), 0), 'numeric(16,2)');
/** Month of the sale (`date_trunc('month', created_at)::date`). */
const SALE_MONTH = literal(`date_trunc('month', "Sale"."created_at")::date`);

/** Finished sales of the `baselineMonths` full months before the current one (database date). */
function baselineWindow(baselineMonths) {
  const months = sequelize.escape(Number(baselineMonths));
  return {
    status: 'done',
    createdAt: {
      [Op.gte]: literal(`date_trunc('month', CURRENT_DATE) - (${months} * INTERVAL '1 month')`),
      [Op.lt]: literal(`date_trunc('month', CURRENT_DATE)`)
    }
  };
}

/** Inner join to the sale's warehouse when the sales are limited to one branch and/or a list of branches. */
function saleBranchInclude({ branchId = null, branchIds = null } = {}) {
  const conditions = [];
  if (branchId != null) conditions.push({ branchId });
  if (Array.isArray(branchIds)) conditions.push({ branchId: { [Op.in]: branchIds } });
  return conditions.length ? [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { [Op.and]: conditions } }] : [];
}

/**
 * Monthly revenue (subtotal less discount), cost of goods and transaction count of the given sales. Revenue and count
 * come from the sales, cost of goods from their lines, so sales with several lines are counted once.
 */
async function monthlySales(saleWhere, include, transaction, { withTransactions = true } = {}) {
  const months = await Sale.findAll({
    attributes: [[SALE_MONTH, 'month'], [moneyOrZero('"Sale"."subtotal" - "Sale"."discount_amount"'), 'revenue'],
      ...(withTransactions ? [[cast(fn('COUNT', col('Sale.id')), 'integer'), 'transactions']] : [])],
    include, where: saleWhere, group: [SALE_MONTH], order: [[SALE_MONTH, 'ASC']], raw: true, transaction
  });
  if (!months.length) return [];
  const costs = await SaleItem.findAll({
    attributes: [[SALE_MONTH, 'month'], [fn('SUM', literal('"SaleItem"."cost_price" * "SaleItem"."quantity"')), 'cost']],
    include: [{ model: Sale, attributes: [], required: true, where: saleWhere, include }],
    group: [SALE_MONTH], raw: true, transaction
  });
  const costByMonth = new Map(costs.map((row) => [String(row.month), row.cost]));
  return months.map((row) => {
    const result = { month: row.month, revenue: row.revenue, cost_of_goods: roundCost(costByMonth.get(String(row.month)) ?? '0') };
    return withTransactions ? { ...result, transactions: row.transactions } : result;
  });
}

/** `::numeric(16,2)` of a numeric string (half away from zero). */
function roundCost(value) {
  const text = String(value ?? '0');
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text.replace('-', '').split('.');
  let cents = BigInt(`${whole || '0'}${fraction.slice(0, 2).padEnd(2, '0')}`);
  if ((fraction[2] ?? '0') >= '5') cents += 1n;
  const digits = cents.toString().padStart(3, '0');
  return `${negative && cents !== 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * Data access for business-planning-service.js. Methods are named after the service method that uses them and return
 * the row shapes the service reads.
 */
export class BusinessPlanningRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** The scenario row (column-named keys, like `SELECT *`); scenarios outside `branchIds` are not found. */
  getScenario(params = {}, transaction = undefined) {
    return BusinessPlanningScenario.findAll({
      attributes: columnAttributes(BusinessPlanningScenario), where: { id: params.id, ...branchScope('branchId', params.branchIds) }, raw: true, transaction
    });
  }
  list(params = {}, transaction = undefined) {
    return BusinessPlanningScenario.findAll({
      attributes: SCENARIO_ATTRIBUTES, where: branchScope('branchId', params.branchIds), order: [['createdAt', 'DESC']], limit: params.limit, raw: true, transaction
    });
  }
  /** Monthly revenue, cost of goods and transactions of the baseline months, optionally for one branch / a branch list. */
  createSales(params = {}, transaction = undefined) {
    return monthlySales(baselineWindow(params.baselineMonths), saleBranchInclude(params), transaction);
  }
  /** Top 10 products of the baseline months by line total, with revenue net of the sale discount share. */
  createSaleItems(params = {}, transaction = undefined) {
    return SaleItem.findAll({
      attributes: ['productName', 'sku', [money(`"SaleItem"."line_total" - CASE WHEN "Sale"."subtotal" > 0
        THEN "Sale"."discount_amount" * "SaleItem"."line_total" / "Sale"."subtotal" ELSE 0 END`), 'revenue']],
      include: [{ model: Sale, attributes: [], required: true, where: baselineWindow(params.baselineMonths), include: saleBranchInclude(params) }],
      group: [col('SaleItem.product_name'), col('SaleItem.sku')], order: [[fn('SUM', col('SaleItem.line_total')), 'DESC']],
      limit: 10, subQuery: false, raw: true, transaction
    });
  }
  /** Active products whose margin is below `minimumMarginPct`, lowest margin first (max 100). */
  createProducts(params = {}, transaction = undefined) {
    const margin = literal('(("sale_price" - "cost_price") / "sale_price" * 100)');
    return Product.findAll({
      attributes: ['name', 'sku', 'salePrice', 'costPrice',
        [literal('CASE WHEN "sale_price" > 0 THEN (("sale_price" - "cost_price") / "sale_price" * 100)::numeric(8,2) ELSE 0 END'), 'marginPct']],
      where: { active: true, salePrice: { [Op.gt]: 0 }, [Op.and]: [sqlWhere(margin, Op.lt, params.minimumMarginPct)] },
      order: [[literal('"marginPct"'), 'ASC']], limit: 100, raw: true, transaction
    });
  }
  /** Baseline revenue and cost of goods per branch and product category. */
  createSaleItems2(params = {}, transaction = undefined) {
    const branchName = col('Sale->warehouse->branch.name');
    const branchIdColumn = col('Sale->warehouse->branch.id');
    const conditions = [];
    if (params.branchId != null) conditions.push(sqlWhere(branchIdColumn, Op.eq, params.branchId));
    if (Array.isArray(params.branchIds)) conditions.push(sqlWhere(branchIdColumn, { [Op.in]: params.branchIds }));
    return SaleItem.findAll({
      attributes: [[fn('COALESCE', branchName, 'Semua cabang'), 'branchName'], [fn('COALESCE', col('product.category'), 'Tanpa kategori'), 'category'],
        [money(`"SaleItem"."line_total" - CASE WHEN "Sale"."subtotal" > 0 THEN "Sale"."discount_amount" * "SaleItem"."line_total" / "Sale"."subtotal" ELSE 0 END`), 'revenue'],
        [money('"SaleItem"."cost_price" * "SaleItem"."quantity"'), 'cost_of_goods']],
      include: [
        {
          model: Sale, attributes: [], required: true, where: baselineWindow(params.baselineMonths),
          include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: false, include: [{ model: StoreBranch, as: 'branch', attributes: [], required: false }] }]
        },
        { model: Product, as: 'product', attributes: [], required: false }
      ],
      where: conditions.length ? { [Op.and]: conditions } : {},
      group: [branchName, col('product.category')], order: [[fn('SUM', col('SaleItem.line_total')), 'DESC']], raw: true, transaction
    });
  }
  async createInsertBusinessPlanningScenarios(params = {}, transaction = undefined) {
    const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
    await BusinessPlanningScenario.create({
      id: params.id, branchId: params.branchId, name: params.name, baselineMonths: params.baselineMonths, projectionMonths: params.projectionMonths,
      periodStart: params.periodStart, assumptions: parse(params.assumptions), baseline: parse(params.baseline), projections: parse(params.projections),
      snapshot: parse(params.snapshot), riskSummary: parse(params.riskSummary), reviewDueAt: params.reviewDueAt,
      plannedOpeningDate: params.plannedOpeningDate, createdBy: params.actorId
    }, { transaction });
    return [undefined, 1];
  }
  /**
   * Records a review: optionally a new due date and note, the reviewer and time, and clears the overdue-review risk
   * (risk entries without a code are dropped as well, like the original JSON filter).
   */
  review(params = {}, transaction = undefined) {
    const run = async (t) => {
      const current = await BusinessPlanningScenario.findOne({ attributes: ['riskSummary'], where: { id: params.id }, lock: t.LOCK.UPDATE, raw: true, transaction: t });
      if (!current) return [];
      const risks = (Array.isArray(current.riskSummary) ? current.riskSummary : []).filter((item) => item && typeof item === 'object'
        && !Array.isArray(item) && item.code != null && String(item.code) !== REVIEW_OVERDUE);
      const values = { lastReviewedAt: fn('now'), lastReviewedBy: params.actorId, riskSummary: risks };
      if (params.hasReviewDueAt) values.reviewDueAt = params.reviewDueAt;
      if (params.hasReviewNote) values.reviewNote = params.reviewNote;
      await BusinessPlanningScenario.update(values, { where: { id: params.id }, transaction: t });
      return BusinessPlanningScenario.findAll({ attributes: ['id', 'reviewDueAt', 'lastReviewedAt', 'reviewNote'], where: { id: params.id }, raw: true, transaction: t });
    };
    return transaction ? run(transaction) : sequelize.transaction(run);
  }
  /** Moves the opening stage; actual opening date, startup capital and note change only when given. */
  async updateOpeningProgress(params = {}, transaction = undefined) {
    const values = { openingStage: params.openingStage };
    if (params.hasActualOpeningDate) values.actualOpeningDate = params.actualOpeningDate;
    if (params.hasActualStartupCapital) values.actualStartupCapital = params.actualStartupCapital;
    if (params.note != null && params.note !== '') values.reviewNote = params.note;
    const [count] = await BusinessPlanningScenario.update(values, { where: { id: params.id }, transaction });
    if (!count) return [];
    return BusinessPlanningScenario.findAll({
      attributes: ['id', 'openingStage', 'plannedOpeningDate', 'actualOpeningDate',
        [literal(`NULLIF("assumptions"->>'openingBudget', '')::numeric`), 'openingBudget'], 'actualStartupCapital'],
      where: { id: params.id }, raw: true, transaction
    });
  }
  /** Monthly revenue and cost of goods of finished sales in the given months (`YYYY-MM-01`), optionally for one branch. */
  compareActuals(params = {}, transaction = undefined) {
    const saleWhere = { status: 'done', [Op.and]: [sqlWhere(SALE_MONTH, { [Op.in]: params.periods })] };
    return monthlySales(saleWhere, saleBranchInclude({ branchId: params.branchId }), transaction, { withTransactions: false });
  }
}
