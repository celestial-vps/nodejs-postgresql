import { Op, cast, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  StoreBranch, Product, PosShelfLayout, PosMarkdownPolicy, PosBranchProductStatus, PosBranchProductStatusHistory, InventorySetting,
  InventoryWarehouse, PosQualityHold, PosProductSubstitute, PosShelfInspection, PosProductReadiness, PosBlockedCheckoutEvent,
  PosDisplayStock, User
} from '../config/models.js';
import { fromJsonText, insertReturning, updateReturning, upsertReturning } from './model-rows.js';

/** `name ILIKE pattern OR sku ILIKE pattern` (plus an exact barcode match when asked); no filter for an empty search. */
function productSearch(search, pattern, { barcode = false } = {}) {
  if (!search) return {};
  const conditions = [{ name: { [Op.iLike]: pattern } }, { sku: { [Op.iLike]: pattern } }];
  if (barcode) conditions.push({ barcode: search });
  return { [Op.or]: conditions };
}

/** LEFT JOINs of a product to its status and display stock in one branch. */
function branchProductIncludes(branchId) {
  return [
    { model: PosBranchProductStatus, as: 'branchStatus', attributes: [], required: false, where: { branchId } },
    { model: PosDisplayStock, as: 'displayStock', attributes: [], required: false, where: { branchId, stockType: 'display' } }
  ];
}

/** Ids (lowercase) of the given products that have an approved, unexpired quality hold in the branch. */
async function heldProductIds(branchId, productIds, transaction) {
  if (!productIds.length) return new Set();
  const holds = await PosQualityHold.findAll({
    attributes: ['productId'],
    where: {
      branchId, productId: { [Op.in]: productIds }, status: 'approved',
      [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: fn('NOW') } }]
    },
    raw: true, transaction
  });
  return new Set(holds.map((hold) => String(hold.productId).toLowerCase()));
}

/** `CAST(value AS date)` of a date-only string or Date, as a 'YYYY-MM-DD' string shifted by `days`. */
function dateOnly(value, days = 0) {
  const text = value instanceof Date ? value.toISOString() : String(value);
  const date = new Date(`${text.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Data access for pos-merchandising-service.js. Methods are named after the service method that uses them and
 * return the row shapes the service reads.
 */
export class PosMerchandisingRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  assertBranchAccess(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id'], where: { id: params.branchId, active: true }, raw: true, transaction });
  }
  assertProduct(params = {}, transaction = undefined) {
    return Product.findAll({ attributes: ['id'], where: { id: params.productId, active: true }, raw: true, transaction });
  }
  assertProducts(params = {}, transaction = undefined) {
    return Product.findAll({ attributes: ['id'], where: { id: params.productIds, active: true }, raw: true, transaction });
  }
  /** Transaction-scoped advisory lock per branch and product. PostgreSQL function without a model equivalent. */
  lockBranchProduct(params = {}, transaction = undefined) {
    return this.db.query('SELECT pg_advisory_xact_lock(hashtext(:branchId), hashtext(:productId))', { replacements: params, transaction });
  }
  getLayout(params = {}, transaction = undefined) {
    return PosShelfLayout.findAll({ attributes: ['id', 'branchId', 'name', 'zone', 'placements'], where: { id: params.layoutId }, raw: true, transaction });
  }
  /** Active products (max 250) with their branch status, display quantity and readiness checklist. */
  async listBranchProducts(params = {}, transaction = undefined) {
    const rows = await Product.findAll({
      attributes: [['id', 'productId'], 'sku', 'name', 'salePrice', [col('branchStatus.status'), 'status'],
        [col('branchStatus.markdown_price'), 'markdownPrice'], [col('branchStatus.note'), 'note'],
        [col('branchStatus.updated_at'), 'updatedAt'], [col('displayStock.quantity'), 'displayQuantity'],
        [col('branchReadiness.checklist'), 'readiness']],
      include: [
        ...branchProductIncludes(params.branchId),
        { model: PosProductReadiness, as: 'branchReadiness', attributes: [], required: false, where: { branchId: params.branchId } }
      ],
      where: { active: true, ...productSearch(params.search, params.pattern) },
      order: [['name', 'ASC'], ['sku', 'ASC']], limit: 250, subQuery: false, raw: true, transaction
    });
    return rows.map((row) => ({ ...row, status: row.status ?? 'sellable', readiness: row.readiness ?? {} }));
  }
  setProductStatus(params = {}, transaction = undefined) {
    return Product.findAll({ attributes: ['salePrice', 'costPrice'], where: { id: params.productId }, raw: true, transaction });
  }
  setProductStatusPosMarkdownPolicies(params = {}, transaction = undefined) {
    return PosMarkdownPolicy.findAll({ attributes: ['maxMarkdownPercent', 'minimumMarginPercent'], where: { branchId: params.branchId }, raw: true, transaction });
  }
  discountPercentPosBranchProductStatus(params = {}, transaction = undefined) {
    return PosBranchProductStatus.findAll({ attributes: ['status', 'markdownPrice'], where: { branchId: params.branchId, productId: params.productId }, lock: true, raw: true, transaction });
  }
  async discountPercentInsertPosBranchProductStatus(params = {}, transaction = undefined) {
    await upsertReturning(PosBranchProductStatus, {
      branchId: params.branchId, productId: params.productId, status: params.status, markdownPrice: params.markdownPrice,
      note: params.note, updatedBy: params.actorId
    }, ['branchId', 'productId'], ['status', 'markdownPrice', 'note', 'updatedBy'], { transaction });
    return [[], { rowCount: 1 }];
  }
  discountPercentInsertPosBranchProductStatusHistory(params = {}, transaction = undefined) {
    return PosBranchProductStatusHistory.create({ id: params.id, branchId: params.branchId, productId: params.productId, previousStatus: params.previousStatus, newStatus: params.newStatus, markdownPrice: params.markdownPrice, reason: params.reason, changedBy: params.actorId }, { transaction });
  }
  listStatusHistory(params = {}, transaction = undefined) {
    return PosBranchProductStatusHistory.findAll({ attributes: ['id', 'previousStatus', 'newStatus', 'markdownPrice', 'reason', 'changedBy', 'changedAt'], where: { branchId: params.branchId, productId: params.productId }, order: [['changedAt', 'DESC']], limit: 100, raw: true, transaction });
  }
  /** Quality holds of the branch (max 200), pending first, newest first. */
  listQualityHolds(params = {}, transaction = undefined) {
    return PosQualityHold.findAll({
      attributes: ['id', 'branchId', 'productId', [col('product.sku'), 'sku'], [col('product.name'), 'productName'], 'warehouseId',
        'itemCondition', 'quantity', 'reason', 'status', 'expiresAt', 'requestedBy', 'decidedBy', 'decisionNote', 'createdAt'],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { branchId: params.branchId },
      order: [[literal(`CASE "PosQualityHold"."status" WHEN 'pending' THEN 0 ELSE 1 END`), 'ASC'], ['createdAt', 'DESC']],
      limit: 200, raw: true, transaction
    });
  }
  statementInventoryWarehouses(params = {}, transaction = undefined) {
    return InventoryWarehouse.findAll({ attributes: ['id'], where: { id: params.warehouseId, branchId: params.branchId, active: true }, raw: true, transaction });
  }
  statementInsertPosQualityHolds(params = {}, transaction = undefined) {
    return insertReturning(PosQualityHold, { id: params.id, branchId: params.branchId, productId: params.productId, warehouseId: params.warehouseId, itemCondition: params.itemCondition, quantity: params.quantity, reason: params.reason, expiresAt: params.expiresAt, requestedBy: params.actorId }, { transaction }, ['id', 'branchId', 'productId', 'warehouseId', 'itemCondition', 'quantity', 'reason', 'status', 'expiresAt', 'createdAt']);
  }
  decideQualityHold(params = {}, transaction = undefined) {
    return PosQualityHold.findAll({ attributes: ['id', 'branchId', 'productId', 'status'], where: { id: params.holdId }, lock: true, raw: true, transaction });
  }
  statementUpdatePosQualityHolds(params = {}, transaction = undefined) {
    return updateReturning(PosQualityHold, { status: params.status, decisionNote: params.decisionNote, decidedBy: params.actorId }, { where: { id: params.holdId }, transaction }, ['id', 'branchId', 'productId', 'status', 'decisionNote', 'decidedBy', 'updatedAt']);
  }
  listDisplayStock(params = {}, transaction = undefined) {
    return PosDisplayStock.findAll({
      attributes: ['productId', [col('product.sku'), 'sku'], [col('product.name'), 'name'], 'stockType', 'quantity', 'note', 'updatedAt'],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { branchId: params.branchId },
      order: [[col('product.name'), 'ASC'], ['stockType', 'ASC']], raw: true, transaction
    });
  }
  /** Upsert per branch, product and stock type. */
  setDisplayStock(params = {}, transaction = undefined) {
    return upsertReturning(PosDisplayStock, {
      branchId: params.branchId, productId: params.productId, stockType: params.stockType, quantity: params.quantity,
      note: params.note, updatedBy: params.actorId
    }, ['branchId', 'productId', 'stockType'], ['quantity', 'note', 'updatedBy'], { transaction },
    ['branchId', 'productId', 'stockType', 'quantity', 'note', 'updatedAt']);
  }
  getMarkdownPolicy(params = {}, transaction = undefined) {
    return PosMarkdownPolicy.findAll({ attributes: ['branchId', 'maxMarkdownPercent', 'minimumMarginPercent', 'approvalThresholdPercent', 'updatedAt'], where: { branchId: params.branchId }, raw: true, transaction });
  }
  setMarkdownPolicy(params = {}, transaction = undefined) {
    return upsertReturning(PosMarkdownPolicy, {
      branchId: params.branchId, maxMarkdownPercent: params.maxMarkdownPercent, minimumMarginPercent: params.minimumMarginPercent,
      approvalThresholdPercent: params.approvalThresholdPercent, updatedBy: params.actorId
    }, ['branchId'], ['maxMarkdownPercent', 'minimumMarginPercent', 'approvalThresholdPercent', 'updatedBy'], { transaction },
    ['branchId', 'maxMarkdownPercent', 'minimumMarginPercent', 'approvalThresholdPercent', 'updatedAt']);
  }
  listSubstitutes(params = {}, transaction = undefined) {
    return PosProductSubstitute.findAll({
      attributes: ['id', 'productId', [col('product.sku'), 'productSku'], [col('product.name'), 'productName'], 'substituteProductId',
        [col('substituteProduct.sku'), 'substituteSku'], [col('substituteProduct.name'), 'substituteName'], 'reason', 'active', 'approvedAt'],
      include: [
        { model: Product, as: 'product', attributes: [], required: true },
        { model: Product, as: 'substituteProduct', attributes: [], required: true }
      ],
      where: { branchId: params.branchId, ...(params.productId == null ? {} : { productId: params.productId }) },
      order: [[col('product.name'), 'ASC'], [col('substituteProduct.name'), 'ASC']], raw: true, transaction
    });
  }
  /** Upsert per branch, product and substitute; an existing pair is re-activated and re-approved. */
  createSubstitute(params = {}, transaction = undefined) {
    return upsertReturning(PosProductSubstitute, {
      id: params.id, branchId: params.branchId, productId: params.productId, substituteProductId: params.substituteProductId,
      reason: params.reason, active: true, approvedBy: params.actorId, approvedAt: new Date(), createdBy: params.actorId
    }, ['branchId', 'productId', 'substituteProductId'], ['reason', 'active', 'approvedBy', 'approvedAt'], { transaction },
    ['id', 'branchId', 'productId', 'substituteProductId', 'reason', 'active', 'approvedAt']);
  }
  deactivateSubstitutePosProductSubstitutes(params = {}, transaction = undefined) {
    return PosProductSubstitute.findAll({ attributes: ['id', 'branchId'], where: { id: params.substituteId }, raw: true, transaction });
  }
  deactivateSubstituteUpdatePosProductSubstitutes(params = {}, transaction = undefined) {
    return updateReturning(PosProductSubstitute, { active: false }, { where: { id: params.substituteId }, transaction }, ['id', 'active']);
  }
  listShelfLayouts(params = {}, transaction = undefined) {
    return PosShelfLayout.findAll({ attributes: ['id', 'branchId', 'name', 'zone', 'placements', 'updatedAt'], where: { branchId: params.branchId }, order: [['zone', 'ASC'], ['name', 'ASC']], raw: true, transaction });
  }
  /** Creates the layout, or updates name, zone and placements of an existing id (its branch never changes). */
  statementInsertPosShelfLayouts(params = {}, transaction = undefined) {
    return upsertReturning(PosShelfLayout, {
      id: params.id, branchId: params.branchId, name: params.name, zone: params.zone,
      placements: fromJsonText(params.placements), updatedBy: params.actorId
    }, ['id'], ['name', 'zone', 'placements', 'updatedBy'], { transaction },
    ['id', 'branchId', 'name', 'zone', 'placements', 'updatedAt']);
  }
  listShelfInspections(params = {}, transaction = undefined) {
    return PosShelfInspection.findAll({ attributes: ['id', 'checklist', 'notes', 'inspectedBy', 'inspectedAt'], where: { layoutId: params.layoutId }, order: [['inspectedAt', 'DESC']], limit: 50, raw: true, transaction });
  }
  createShelfInspection(params = {}, transaction = undefined) {
    return insertReturning(PosShelfInspection, {
      id: params.id, layoutId: params.layoutId, checklist: fromJsonText(params.checklist), notes: params.notes, inspectedBy: params.actorId
    }, { transaction }, ['id', 'layoutId', 'checklist', 'notes', 'inspectedAt']);
  }
  getReadiness(params = {}, transaction = undefined) {
    return PosProductReadiness.findAll({ attributes: ['checklist', 'updatedAt'], where: { branchId: params.branchId, productId: params.productId }, raw: true, transaction });
  }
  setReadiness(params = {}, transaction = undefined) {
    return upsertReturning(PosProductReadiness, {
      branchId: params.branchId, productId: params.productId, checklist: fromJsonText(params.checklist), updatedBy: params.actorId
    }, ['branchId', 'productId'], ['checklist', 'updatedBy'], { transaction }, ['branchId', 'productId', 'checklist', 'updatedAt']);
  }
  /**
   * POS catalog preview (max 100 active products): status is 'hold' while an approved quality hold is active, the sell
   * price is the markdown price on clearance, and hasSubstitutes tells whether active substitutes exist in the branch.
   */
  async previewCatalog(params = {}, transaction = undefined) {
    const products = await Product.findAll({
      attributes: [['id', 'productId'], 'sku', 'name', 'barcode', [col('Product.sale_price'), 'regularPrice'], 'unit',
        [col('branchStatus.status'), 'branchStatus'], [col('branchStatus.markdown_price'), 'markdownPrice'],
        [col('displayStock.quantity'), 'displayQuantity']],
      include: branchProductIncludes(params.branchId),
      where: { active: true, ...productSearch(params.search, params.pattern, { barcode: true }) },
      order: [['name', 'ASC'], ['sku', 'ASC']], limit: 100, subQuery: false, raw: true, transaction
    });
    const productIds = products.map((product) => product.productId);
    const held = await heldProductIds(params.branchId, productIds, transaction);
    const substitutes = productIds.length ? await PosProductSubstitute.findAll({
      attributes: ['productId'], where: { branchId: params.branchId, productId: { [Op.in]: productIds }, active: true }, raw: true, transaction
    }) : [];
    const withSubstitutes = new Set(substitutes.map((row) => String(row.productId).toLowerCase()));
    return products.map(({ branchStatus, markdownPrice, displayQuantity, ...product }) => {
      const key = String(product.productId).toLowerCase();
      return {
        ...product,
        status: held.has(key) ? 'hold' : branchStatus ?? 'sellable',
        sellPrice: branchStatus === 'clearance' ? markdownPrice : product.regularPrice,
        displayQuantity,
        hasSubstitutes: withSubstitutes.has(key)
      };
    });
  }
  statementInsertPosBlockedCheckoutEvents(params = {}, transaction = undefined) {
    return PosBlockedCheckoutEvent.create({ id: params.id, attemptId: params.attemptId, branchId: params.branchId, productId: params.productId, attemptedBy: params.attemptedBy, quantity: params.quantity, channel: params.channel, reason: params.reason }, { transaction });
  }
  /**
   * Branch of the checkout warehouse: the given warehouse, else the configured default, else the active POS default
   * (the first of these that is set). Empty when that warehouse is inactive or none is set.
   */
  async assertCheckoutProducts(params = {}, transaction = undefined) {
    let warehouseId = params.warehouseId ?? null;
    if (warehouseId == null) {
      const setting = await InventorySetting.findOne({ attributes: ['defaultWarehouseId'], where: { id: 'default' }, raw: true, transaction });
      warehouseId = setting?.defaultWarehouseId ?? null;
    }
    if (warehouseId == null) {
      const posDefault = await InventoryWarehouse.findOne({ attributes: ['id'], where: { isPosDefault: true, active: true }, raw: true, transaction });
      warehouseId = posDefault?.id ?? null;
    }
    if (warehouseId == null) return [];
    return InventoryWarehouse.findAll({ attributes: ['branchId'], where: { id: warehouseId, active: true }, raw: true, transaction });
  }
  /** Checkout status of the given products in the branch: branch status, markdown price and an active quality hold. */
  async statementPosQualityHolds(params = {}, transaction = undefined) {
    const products = await Product.findAll({
      attributes: [['id', 'productId'], 'sku', 'salePrice', [col('branchStatus.status'), 'status'], [col('branchStatus.markdown_price'), 'markdownPrice']],
      include: [{ model: PosBranchProductStatus, as: 'branchStatus', attributes: [], required: false, where: { branchId: params.branchId } }],
      where: { id: { [Op.in]: params.productIds } }, raw: true, transaction
    });
    const held = await heldProductIds(params.branchId, products.map((product) => product.productId), transaction);
    return products.map((product) => ({
      branchId: params.branchId, ...product, qualityHeld: held.has(String(product.productId).toLowerCase())
    }));
  }
  /**
   * Blocked checkout attempts, newest first. Filters (all optional): branchId, branchIds (a list), from and to (dates,
   * `to` inclusive); paged by limit and offset.
   */
  statement(params = {}, transaction = undefined) {
    const where = {};
    if (params.branchId) where.branchId = params.branchId;
    if (Array.isArray(params.branchIds)) where[Op.and] = [{ branchId: { [Op.in]: params.branchIds } }];
    const attemptedAt = {};
    if (params.from) attemptedAt[Op.gte] = cast(dateOnly(params.from), 'date');
    if (params.to) attemptedAt[Op.lt] = cast(dateOnly(params.to, 1), 'date');
    if (Reflect.ownKeys(attemptedAt).length) where.attemptedAt = attemptedAt;
    return PosBlockedCheckoutEvent.findAll({
      attributes: ['id', 'attemptId', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'],
        'productId', [col('product.sku'), 'sku'], [col('product.name'), 'productName'], 'attemptedBy',
        [col('attemptedByUser.name'), 'attemptedByName'], 'quantity', 'channel', 'reason', 'attemptedAt'],
      include: [
        { model: StoreBranch, as: 'branch', attributes: [], required: true },
        { model: Product, as: 'product', attributes: [], required: true },
        { model: User, as: 'attemptedByUser', attributes: [], required: false }
      ],
      where, order: [['attemptedAt', 'DESC'], ['id', 'DESC']], limit: params.limit, offset: params.offset, raw: true, transaction
    });
  }
}
