import { Op, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  BusinessRiskRegister, BusinessRiskRegisterEvent, InventoryBalance, InventoryLocation, InventoryWarehouse,
  Product, Sale, SaleItem, StoreBranch, User, Vendor
} from '../config/models.js';
import { columnAttributes, decimalSubtract, fromJsonText, insertReturning, roundDecimal, sumDecimals, updateReturning } from './model-rows.js';

/** Finished sales of the last 90 days (database clock, like `now() - interval '90 days'`). */
const DONE_SALES_LAST_90_DAYS = { status: 'done', createdAt: { [Op.gte]: literal("now() - interval '90 days'") } };
const SALE_REVENUE = '"Sale"."subtotal" - "Sale"."discount_amount"';
const BALANCE_STOCK_VALUE = '"InventoryBalance"."on_hand" * "InventoryBalance"."average_cost"';
const RISK_ATTRIBUTES = ['id', 'branchId', 'title', 'category', 'severity', 'likelihood', 'ownerUserId', 'mitigation',
  'reviewDueAt', 'status', 'createdAt', 'updatedAt'];

/** `branchIds` null means every branch; an array limits `attribute` to those branches (an empty array matches nothing). */
function branchScope(attribute, branchIds) {
  return Array.isArray(branchIds) ? { [attribute]: { [Op.in]: branchIds } } : {};
}

/** `COALESCE(SUM(expression), 0)` rounded to 2 decimals, like `COALESCE(SUM(...),0)::numeric(16,2)`. */
function moneySum(expression) {
  return fn('ROUND', fn('COALESCE', fn('SUM', literal(expression)), 0), 2);
}

function countDistinct(column) {
  return fn('COUNT', fn('DISTINCT', col(column)));
}

/** Joins inventory balances to their warehouse (inner joins, like `JOIN inventory_locations ... JOIN inventory_warehouses`). */
function balanceWarehouse(warehouseWhere = null) {
  const warehouse = { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true };
  if (warehouseWhere) warehouse.where = warehouseWhere;
  return [{ model: InventoryLocation, as: 'location', attributes: [], required: true, include: [warehouse] }];
}

/** Include for sale lines of finished sales of the last 90 days that have a warehouse (optionally filtered). */
function doneSaleOfLast90Days(warehouseWhere = null, saleWhere = {}) {
  const warehouse = { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true };
  if (warehouseWhere) warehouse.where = warehouseWhere;
  return { model: Sale, attributes: [], required: true, where: { ...DONE_SALES_LAST_90_DAYS, ...saleWhere }, include: [warehouse] };
}

const byKey = (rows, key) => new Map(rows.map((row) => [row[key], row]));
const isPositive = (value) => !String(value).startsWith('-') && /[1-9]/.test(String(value));

/**
 * Data access for business-risk-service.js. Methods are named after the service method that uses them and return
 * the row shapes the service and the admin page read (camelCase keys, pg numeric values as strings).
 */
export class BusinessRiskRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** The risk row (column-named keys, like `SELECT *`), locked FOR UPDATE; risks outside `branchIds` are not found. */
  requireRisk(params = {}, transaction = undefined) {
    return BusinessRiskRegister.findAll({
      attributes: columnAttributes(BusinessRiskRegister),
      where: { id: params.id, ...branchScope('branchId', params.branchIds) },
      lock: true, raw: true, transaction
    });
  }
  async recordEvent(params = {}, transaction = undefined) {
    await BusinessRiskRegisterEvent.create({
      id: params.id, riskId: params.riskId, action: params.action, reason: params.reason,
      snapshot: fromJsonText(params.snapshot), changedBy: params.actorId
    }, { transaction });
    return [[], { rowCount: 1 }];
  }
  /** Risks of the scope plus company-wide risks (no branch), overdue first, then by score and last update. */
  async listRisks(params = {}, transaction = undefined) {
    const overdue = literal(`("BusinessRiskRegister"."review_due_at" < CURRENT_DATE AND "BusinessRiskRegister"."status" <> 'resolved')`);
    const where = Array.isArray(params.branchIds)
      ? { [Op.or]: [{ branchId: null }, { branchId: { [Op.in]: params.branchIds } }] }
      : {};
    const rows = await BusinessRiskRegister.findAll({
      attributes: ['id', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'title', 'category',
        'severity', 'likelihood', 'ownerUserId', [col('owner.name'), 'ownerName'], 'mitigation', 'reviewDueAt', 'status',
        'updatedAt', [overdue, 'overdue']],
      include: [{ model: StoreBranch, as: 'branch', attributes: [] }, { model: User, as: 'owner', attributes: [] }],
      where,
      order: [[overdue, 'DESC'], [literal('"BusinessRiskRegister"."severity" * "BusinessRiskRegister"."likelihood"'), 'DESC'], ['updatedAt', 'DESC']],
      raw: true, transaction
    });
    return rows.map((row) => ({
      id: row.id, branchId: row.branchId, branchCode: row.branchCode, branchName: row.branchName, title: row.title,
      category: row.category, severity: row.severity, likelihood: row.likelihood, riskScore: row.severity * row.likelihood,
      ownerUserId: row.ownerUserId, ownerName: row.ownerName, mitigation: row.mitigation, reviewDueAt: row.reviewDueAt,
      status: row.status, updatedAt: row.updatedAt, overdue: row.overdue
    }));
  }
  createRisk(params = {}, transaction = undefined) {
    return insertReturning(BusinessRiskRegister, { id: params.id, branchId: params.branchId, title: params.title, category: params.category, severity: params.severity, likelihood: params.likelihood, ownerUserId: params.ownerUserId, mitigation: params.mitigation, reviewDueAt: params.reviewDueAt, status: params.status, createdBy: params.actorId, updatedBy: params.actorId }, { transaction }, RISK_ATTRIBUTES);
  }
  riskHistory(params = {}, transaction = undefined) {
    return BusinessRiskRegisterEvent.findAll({
      attributes: ['id', 'action', 'reason', 'snapshot', 'changedBy', [col('changedByUser.name'), 'changedByName'], 'createdAt'],
      include: [{ model: User, as: 'changedByUser', attributes: [] }],
      where: { riskId: params.id },
      order: [['createdAt', 'DESC']],
      raw: true, transaction
    });
  }
  /** Active branches with their active warehouse count, 90-day revenue and product stock, highest revenue first. */
  async dependencyMapStoreBranches(params = {}, transaction = undefined) {
    const branches = await StoreBranch.findAll({
      attributes: ['id', 'code', 'name'], where: { active: true, ...branchScope('id', params.branchIds) }, raw: true, transaction
    });
    if (!branches.length) return [];
    const inBranches = { branchId: { [Op.in]: branches.map((branch) => branch.id) } };
    const warehouses = await InventoryWarehouse.findAll({
      attributes: ['branchId', [fn('COUNT', col('InventoryWarehouse.id')), 'warehouses']],
      where: { active: true, ...inBranches }, group: [col('InventoryWarehouse.branch_id')], raw: true, transaction
    });
    const revenue = await Sale.findAll({
      attributes: [[col('warehouse.branch_id'), 'branchId'], [moneySum(SALE_REVENUE), 'revenue90d']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: inBranches }],
      where: DONE_SALES_LAST_90_DAYS, group: [col('warehouse.branch_id')], raw: true, transaction
    });
    const stock = await InventoryBalance.findAll({
      attributes: [[col('location->warehouse.branch_id'), 'branchId'], [countDistinct('InventoryBalance.product_id'), 'products'],
        [moneySum(BALANCE_STOCK_VALUE), 'stockValue']],
      include: balanceWarehouse(inBranches), where: { itemType: 'product' },
      group: [col('location->warehouse.branch_id')], raw: true, transaction
    });
    const warehousesByBranch = byKey(warehouses, 'branchId');
    const revenueByBranch = byKey(revenue, 'branchId');
    const stockByBranch = byKey(stock, 'branchId');
    return branches.map((branch) => ({
      id: branch.id, code: branch.code, name: branch.name,
      warehouses: Number(warehousesByBranch.get(branch.id)?.warehouses ?? 0),
      products: Number(stockByBranch.get(branch.id)?.products ?? 0),
      revenue90d: revenueByBranch.get(branch.id)?.revenue90d ?? '0.00',
      stockValue: stockByBranch.get(branch.id)?.stockValue ?? '0.00'
    })).sort((a, b) => Number(b.revenue90d) - Number(a.revenue90d));
  }
  /** Active warehouses with distinct products, stock value and reserved value, highest stock value first. */
  async dependencyMapInventoryWarehouses(params = {}, transaction = undefined) {
    const balanceColumn = (column) => `"locations->balances"."${column}"`;
    const rows = await InventoryWarehouse.findAll({
      attributes: ['id', 'code', 'name', [col('branch.id'), 'branchId'], [col('branch.name'), 'branchName'],
        [countDistinct('locations->balances.product_id'), 'products'],
        [moneySum(`${balanceColumn('on_hand')} * ${balanceColumn('average_cost')}`), 'stockValue'],
        [moneySum(`${balanceColumn('reserved')} * ${balanceColumn('average_cost')}`), 'reservedValue']],
      include: [
        { model: StoreBranch, as: 'branch', attributes: [], required: true },
        { model: InventoryLocation, as: 'locations', attributes: [], required: false,
          include: [{ model: InventoryBalance, as: 'balances', attributes: [], required: false, where: { itemType: 'product' } }] }
      ],
      where: { active: true, ...branchScope('branchId', params.branchIds) },
      group: [col('InventoryWarehouse.id'), col('branch.id')],
      order: [[literal('"stockValue"'), 'DESC']],
      subQuery: false, raw: true, transaction
    });
    return rows.map((row) => ({ ...row, products: Number(row.products) }));
  }
  /**
   * Active vendors with their products' 90-day revenue and stock value (both within the branch scope), top 100 by stock
   * value. With a branch scope only products sold or stocked in the scope count, and vendors without any are left out.
   */
  async dependencyMapVendors(params = {}, transaction = undefined) {
    const scoped = Array.isArray(params.branchIds);
    const warehouseWhere = scoped ? branchScope('branchId', params.branchIds) : null;
    const vendors = await Vendor.findAll({ attributes: ['id', 'name'], where: { active: true }, raw: true, transaction });
    if (!vendors.length) return [];
    const products = await Product.findAll({
      attributes: ['id', 'vendorId'], where: { vendorId: { [Op.in]: vendors.map((vendor) => vendor.id) } }, raw: true, transaction
    });
    const sales = await SaleItem.findAll({
      attributes: ['productId', [fn('SUM', col('SaleItem.line_total')), 'revenue']],
      include: [doneSaleOfLast90Days(warehouseWhere)],
      group: [col('SaleItem.product_id')], raw: true, transaction
    });
    const stock = await InventoryBalance.findAll({
      attributes: ['productId', [fn('SUM', literal(BALANCE_STOCK_VALUE)), 'stockValue']],
      include: balanceWarehouse(warehouseWhere), where: { itemType: 'product' },
      group: [col('InventoryBalance.product_id')], raw: true, transaction
    });
    const revenueByProduct = new Map(sales.map((row) => [row.productId, row.revenue]));
    const stockByProduct = new Map(stock.map((row) => [row.productId, row.stockValue]));
    const productsByVendor = new Map();
    for (const product of products) {
      if (!productsByVendor.has(product.vendorId)) productsByVendor.set(product.vendorId, []);
      productsByVendor.get(product.vendorId).push(product.id);
    }
    const rows = [];
    for (const vendor of vendors) {
      const productIds = productsByVendor.get(vendor.id) ?? [];
      const tradedIds = productIds.filter((id) => revenueByProduct.has(id) || stockByProduct.has(id));
      if (scoped && !tradedIds.length) continue;
      rows.push({
        id: vendor.id, name: vendor.name, products: scoped ? tradedIds.length : productIds.length,
        revenue90d: roundDecimal(sumDecimals(tradedIds.map((id) => revenueByProduct.get(id) ?? '0'), 2), 2),
        stockValue: roundDecimal(sumDecimals(tradedIds.map((id) => stockByProduct.get(id) ?? '0'), 7), 2)
      });
    }
    return rows.sort((a, b) => Number(b.stockValue) - Number(a.stockValue) || a.name.localeCompare(b.name)).slice(0, 100);
  }
  /** Finished 90-day sales per channel, highest revenue first. */
  async dependencyMapSales(params = {}, transaction = undefined) {
    const include = Array.isArray(params.branchIds)
      ? [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: branchScope('branchId', params.branchIds) }]
      : [];
    const rows = await Sale.findAll({
      attributes: ['channel', [fn('COUNT', col('Sale.id')), 'transactions'], [fn('ROUND', fn('SUM', literal(SALE_REVENUE)), 2), 'revenue90d']],
      include, where: DONE_SALES_LAST_90_DAYS, group: [col('Sale.channel')], order: [[literal('"revenue90d"'), 'DESC']],
      raw: true, transaction
    });
    return rows.map((row) => ({ ...row, transactions: Number(row.transactions) }));
  }
  simulateWarehouseClosureInventoryWarehouses(params = {}, transaction = undefined) {
    return InventoryWarehouse.findAll({
      attributes: ['id', 'name', 'branchId'],
      where: { id: params.warehouseId, ...branchScope('branchId', params.branchIds) }, raw: true, transaction
    });
  }
  /**
   * Products stocked in the closed warehouse with the available stock left in the other warehouses of the scope and
   * the units the warehouse sold in 90 days; most uncovered units first, at most 500 rows. Every row also carries the
   * totals over all affected products.
   */
  async simulateWarehouseClosureInventoryBalances(params = {}, transaction = undefined) {
    const scope = branchScope('branchId', params.branchIds);
    const closed = (await InventoryBalance.findAll({
      attributes: ['productId', [fn('SUM', col('InventoryBalance.on_hand')), 'qty'], [fn('SUM', literal(BALANCE_STOCK_VALUE)), 'value']],
      include: balanceWarehouse({ id: params.warehouseId, ...scope }), where: { itemType: 'product' },
      group: [col('InventoryBalance.product_id')], raw: true, transaction
    })).filter((row) => isPositive(row.qty));
    if (!closed.length) return [];
    const productIds = closed.map((row) => row.productId);
    const alternate = await InventoryBalance.findAll({
      attributes: ['productId', [fn('SUM', fn('GREATEST', literal('"InventoryBalance"."on_hand" - "InventoryBalance"."reserved"'), 0)), 'qty']],
      include: balanceWarehouse({ id: { [Op.ne]: params.warehouseId }, ...scope }),
      where: { itemType: 'product', productId: { [Op.in]: productIds } },
      group: [col('InventoryBalance.product_id')], raw: true, transaction
    });
    const demand = await SaleItem.findAll({
      attributes: ['productId', [fn('SUM', col('SaleItem.quantity')), 'sold90d']],
      include: [doneSaleOfLast90Days(null, { warehouseId: params.warehouseId })],
      where: { productId: { [Op.in]: productIds } },
      group: [col('SaleItem.product_id')], raw: true, transaction
    });
    const products = byKey(await Product.findAll({
      attributes: ['id', 'sku', 'name'], where: { id: { [Op.in]: productIds } }, raw: true, transaction
    }), 'id');
    const alternateByProduct = byKey(alternate, 'productId');
    const demandByProduct = byKey(demand, 'productId');
    const items = closed.filter((row) => products.has(row.productId)).map((row) => {
      const sold = demandByProduct.get(row.productId)?.sold90d ?? '0';
      const alternateStock = alternateByProduct.get(row.productId)?.qty ?? '0';
      const shortfall = decimalSubtract(sold, alternateStock);
      const product = products.get(row.productId);
      return {
        productId: row.productId, sku: product.sku, name: product.name, value: row.value,
        closedWarehouseStock: row.qty, affectedStockValue: roundDecimal(row.value, 2), alternateWarehouseStock: alternateStock,
        soldAtWarehouse90d: sold, potentialUncoveredUnits: isPositive(shortfall) ? shortfall : '0'
      };
    });
    const totals = {
      totalAffectedSkus: items.length,
      totalAffectedStockValue: roundDecimal(sumDecimals(items.map((item) => item.value), 7), 2),
      totalUncoveredSkus: items.filter((item) => isPositive(item.potentialUncoveredUnits)).length
    };
    return items
      .sort((a, b) => Number(b.potentialUncoveredUnits) - Number(a.potentialUncoveredUnits)
        || Number(b.affectedStockValue) - Number(a.affectedStockValue))
      .slice(0, 500)
      .map(({ value, productId, sku, name, ...rest }) => ({ productId, sku, name, ...totals, ...rest }));
  }
  simulateBranchClosureStoreBranches(params = {}, transaction = undefined) {
    return StoreBranch.findAll({
      attributes: ['id', 'code', 'name'],
      where: { id: params.branchId, active: true, ...branchScope('id', params.branchIds) }, raw: true, transaction
    });
  }
  /** 90-day revenue, cost of goods and transaction count of the branch's finished sales, as one row. */
  async simulateBranchClosureSales(params = {}, transaction = undefined) {
    const inBranch = { branchId: params.branchId };
    const [sales] = await Sale.findAll({
      attributes: [[moneySum(SALE_REVENUE), 'revenue90d'], [countDistinct('Sale.id'), 'transactions90d']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: inBranch }],
      where: DONE_SALES_LAST_90_DAYS, raw: true, transaction
    });
    const [cost] = await SaleItem.findAll({
      attributes: [[moneySum('"SaleItem"."cost_price" * "SaleItem"."quantity"'), 'costOfGoods90d']],
      include: [doneSaleOfLast90Days(inBranch)], raw: true, transaction
    });
    return [{ revenue90d: sales.revenue90d, costOfGoods90d: cost.costOfGoods90d, transactions90d: Number(sales.transactions90d) }];
  }
  /** Product stock value of the branch, as one row `{ stockValue }`. */
  simulateBranchClosureInventoryBalances(params = {}, transaction = undefined) {
    return InventoryBalance.findAll({
      attributes: [[moneySum(BALANCE_STOCK_VALUE), 'stockValue']],
      include: balanceWarehouse({ branchId: params.branchId }), where: { itemType: 'product' }, raw: true, transaction
    });
  }
  /** Recipient branches (other than the closed one) with their active warehouse count and product stock value. */
  async simulateBranchClosureStoreBranches2(params = {}, transaction = undefined) {
    const balanceColumn = (column) => `"warehouses->locations->balances"."${column}"`;
    const rows = await StoreBranch.findAll({
      attributes: ['id', 'code', 'name', [countDistinct('warehouses.id'), 'warehouses'],
        [moneySum(`${balanceColumn('on_hand')} * ${balanceColumn('average_cost')}`), 'availableStockValue']],
      include: [{
        model: InventoryWarehouse, as: 'warehouses', attributes: [], required: false, where: { active: true },
        include: [{ model: InventoryLocation, as: 'locations', attributes: [], required: false,
          include: [{ model: InventoryBalance, as: 'balances', attributes: [], required: false, where: { itemType: 'product' } }] }]
      }],
      where: { id: { [Op.in]: params.recipientBranchIds, [Op.ne]: params.branchId } },
      group: [col('StoreBranch.id')], subQuery: false, raw: true, transaction
    });
    return rows.map((row) => ({ ...row, warehouses: Number(row.warehouses) }));
  }
  /** Applies `changes` (attribute → value, only the attributes to change) and returns the updated risk. */
  updateRisk(params = {}, transaction = undefined) {
    return updateReturning(BusinessRiskRegister, { ...params.changes, updatedBy: params.actorId },
      { where: { id: params.id }, transaction }, RISK_ATTRIBUTES);
  }
}
