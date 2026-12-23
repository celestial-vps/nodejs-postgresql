import { Sequelize, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { RawMaterial, PurchaseRequisition, Vendor, PurchaseRequisitionLine, PurchaseRfqQuote, User } from '../config/models.js';
/**
 * SQL of purchase-requisition-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class PurchaseRequisitionRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  listPurchaseRequisitions(params = {}, transaction = undefined) {
    return PurchaseRequisition.findAll({
      attributes: [...this.columnAttributes(PurchaseRequisition), [col('requester.name'), 'requested_by_name'], [col('reviewer.name'), 'reviewed_by_name']],
      include: [
        { model: User, as: 'requester', attributes: [], required: true },
        { model: User, as: 'reviewer', attributes: [], required: false }
      ],
      // Pending requisitions first, then the newest.
      order: [[Sequelize.where(col('PurchaseRequisition.status'), 'pending'), 'DESC'], ['createdAt', 'DESC']],
      limit: 500,
      subQuery: false,
      raw: true,
      transaction
    });
  }
  listPurchaseRequisitionLines(params = {}, transaction = undefined) {
    return PurchaseRequisitionLine.findAll({
      attributes: [...this.columnAttributes(PurchaseRequisitionLine), [col('rawMaterial.name'), 'material_name'], [col('rawMaterial.sku'), 'material_sku'], [col('rawMaterial.unit'), 'material_unit']],
      include: [{ model: RawMaterial, as: 'rawMaterial', attributes: [], required: true }],
      where: { requisitionId: params.ids },
      order: [[col('rawMaterial.name'), 'ASC']],
      raw: true,
      transaction
    });
  }
  listPurchaseRfqQuotes(params = {}, transaction = undefined) {
    return PurchaseRfqQuote.findAll({
      attributes: [...this.columnAttributes(PurchaseRfqQuote), [col('vendor.name'), 'vendor_name']],
      include: [{ model: Vendor, as: 'vendor', attributes: [], required: true }],
      where: { requisitionId: params.ids },
      order: [['quotedAmount', 'ASC'], ['createdAt', 'ASC']],
      raw: true,
      transaction
    });
  }
  createRawMaterials(params = {}, transaction = undefined) {
    return RawMaterial.findAll({ attributes: ['id'], where: { id: params.ids, active: true }, raw: true, transaction });
  }
  /** Resolves to `[[row], { rowCount: 1 }]`, the shape of the untyped INSERT ... RETURNING * it replaced. */
  async createInsertPurchaseRequisitions(params = {}, transaction = undefined) {
    const created = await PurchaseRequisition.create({
      id: params.id, reference: params.reference, branchId: params.branchId, requestedBy: params.actorId,
      neededBy: params.neededBy, purpose: params.purpose
    }, { transaction, returning: true });
    return [[this.columnRow(PurchaseRequisition, created)], { rowCount: 1 }];
  }
  statement(params = {}, transaction = undefined) {
    return PurchaseRequisitionLine.create({ id: params.id, requisitionId: params.requisitionId, rawMaterialId: params.rawMaterialId, quantity: params.quantity, estimatedUnitCost: params.estimatedUnitCost, notes: params.notes }, { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  /** Locked requisition as `[[row], { rowCount }]` (column-named row), like the untyped SELECT * FOR UPDATE. */
  async reviewPurchaseRequisitions(params = {}, transaction = undefined) {
    const rows = await PurchaseRequisition.findAll({
      attributes: this.columnAttributes(PurchaseRequisition), where: { id: params.id }, lock: true, raw: true, transaction
    });
    return [rows, { rowCount: rows.length }];
  }
  async reviewUpdatePurchaseRequisitions(params = {}, transaction = undefined) {
    const [count, updated = []] = await PurchaseRequisition.update({
      status: params.status, reviewedBy: params.reviewerId, reviewedAt: fn('now'), reviewNote: params.note
    }, { where: { id: params.id }, returning: true, transaction });
    return [updated.map((row) => this.columnRow(PurchaseRequisition, row)), { rowCount: count }];
  }
  recordQuotePurchaseRequisitions(params = {}, transaction = undefined) {
    return PurchaseRequisition.findOne({ attributes: ['status'], where: { id: params.id }, raw: true, transaction });
  }
  recordQuoteVendors(params = {}, transaction = undefined) {
    return Vendor.findOne({ attributes: ['id'], where: { id: params.id, active: true }, raw: true, transaction });
  }
  /** Upserts the quote of (requisition, vendor, reference); resolves to `[[row], { rowCount: 1 }]`. */
  async recordQuoteInsertPurchaseRfqQuotes(params = {}, transaction = undefined) {
    const values = {
      id: params.id, requisitionId: params.requisitionId, vendorId: params.vendorId, quoteReference: params.quoteReference,
      quotedAmount: params.quotedAmount, validUntil: params.validUntil, notes: params.notes, attachmentUrl: params.attachmentUrl,
      recordedBy: params.actorId
    };
    await PurchaseRfqQuote.bulkCreate([values], {
      conflictAttributes: ['requisitionId', 'vendorId', 'quoteReference'],
      updateOnDuplicate: ['quotedAmount', 'validUntil', 'notes', 'attachmentUrl'],
      transaction
    });
    const stored = await PurchaseRfqQuote.findOne({
      where: { requisitionId: params.requisitionId, vendorId: params.vendorId, quoteReference: params.quoteReference }, transaction
    });
    return [[this.columnRow(PurchaseRfqQuote, stored)], { rowCount: 1 }];
  }
  /** Finder attributes selecting every column under its own (snake_case) name, like `SELECT *`. */
  columnAttributes(model) {
    return Object.entries(model.rawAttributes).map(([attribute, definition]) => {
      const column = definition.field ?? attribute;
      return column === attribute ? attribute : [column, column];
    });
  }
  /** A model instance as a row keyed by column name, like `RETURNING *`. */
  columnRow(model, instance) {
    const values = instance.get({ plain: true });
    return Object.fromEntries(Object.entries(model.rawAttributes).map(([attribute, definition]) => [definition.field ?? attribute, values[attribute] ?? null]));
  }
}
