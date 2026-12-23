import { randomUUID } from 'node:crypto';
import { UniqueConstraintError, Op } from 'sequelize';
import { CashierShift, PosShiftNote, Customer, PaymentSettlementImport, PaymentSettlementRow, PosOfflineSubmission, PosBusinessPolicy, PosPriceRule, PosPromotion, Product, Sale, SaleItem, InventoryWarehouse } from '../config/models.js';
/**
 * Sequelize model code of pos-extended-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PosExtendedDataRepository {
  static modelsDefaults = {
    CashierShift, PosShiftNote, Customer, PaymentSettlementImport, PaymentSettlementRow,
    PosOfflineSubmission, PosBusinessPolicy, PosPriceRule, PosPromotion,
    Product, Sale, SaleItem, InventoryWarehouse
  };
  assertWarehouseBranchAccessInventoryWarehouseFindByPk(models, warehouseId, transaction) {
    return models.InventoryWarehouse.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
  }
  requireOpenShiftCashierShiftFindOne(models, shiftId, userId, transaction) {
    return models.CashierShift.findOne({
      where: { id: shiftId, userId, status: 'open' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  getCurrentShiftCashierShiftFindOne(models, userId) {
    return models.CashierShift.findOne({
        where: { userId, status: 'open' },
        order: [['openedAt', 'DESC']]
      });
  }
  listShiftNotesCashierShiftFindByPk(models, shiftId) {
    return models.CashierShift.findByPk(shiftId);
  }
  listShiftNotesPosShiftNoteFindAll(models, shiftId) {
    return models.PosShiftNote.findAll({
        where: { cashierShiftId: shiftId }, order: [['createdAt', 'ASC']]
      });
  }
  createShiftNoteCashierShiftFindByPk(models, shiftId, transaction) {
    return models.CashierShift.findByPk(shiftId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createShiftNotePosShiftNoteCreate(models, shiftId, userId, note, transaction) {
    return models.PosShiftNote.create({
          id: randomUUID(), cashierShiftId: shiftId, userId, note: note.trim(), createdAt: new Date()
        }, { transaction });
  }
  openShiftInventoryWarehouseFindByPk(models, warehouseId, transaction) {
    return models.InventoryWarehouse.findByPk(warehouseId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  openShiftCashierShiftCreate(models, userId, warehouseId, openingFloat, openingNote, transaction) {
    return models.CashierShift.create({
            id: randomUUID(),
            userId,
            warehouseId: warehouseId ?? null,
            openingFloat,
            openingNote: openingNote || null,
            openedAt: new Date(),
            status: 'open'
          }, { transaction });
  }
  openShiftCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  closeShiftCashierShiftFindByPk2(models, id, transaction) {
    return models.CashierShift.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  closeShiftSaleSum(models, id, transaction) {
    return models.Sale.sum('giftCardAmount', {
            where: { cashierShiftId: id, status: 'done', paymentMethod: 'cash' },
            transaction
          });
  }
  closeShiftSaleSum2(models, id, transaction) {
    return models.Sale.sum('storeCreditAmount', {
            where: { cashierShiftId: id, status: 'done', paymentMethod: 'cash' },
            transaction
          });
  }
  listShiftsInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  listShiftsCashierShiftFindAndCountAll(models, branchIds, warehouseIds, limit, page) {
    return models.CashierShift.findAndCountAll({
        include: [{ model: models.InventoryWarehouse, as: 'warehouse', required: Array.isArray(branchIds), ...(Array.isArray(branchIds) ? { where: { id: { [Op.in]: warehouseIds } } } : {}) }],
        order: [['openedAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  listPromotionsCondition(activeOnly, now) {
    return activeOnly
        ? { active: true, startsAt: { [Op.lte]: now }, endsAt: { [Op.gt]: now } }
        : {};
  }
  listPromotionsPosPromotionFindAll(models, where) {
    return models.PosPromotion.findAll({ where, order: [['startsAt', 'DESC']], limit: 200 });
  }
  createPromotionPosPromotionCreate(models, input, actorId) {
    return models.PosPromotion.create({
        ...input,
        code: input.code || null,
        createdBy: actorId
      });
  }
  getBusinessPolicyPosBusinessPolicyFindByPk(models) {
    return models.PosBusinessPolicy.findByPk(1);
  }
  updateBusinessPolicyPosBusinessPolicyFindByPk(models) {
    return models.PosBusinessPolicy.findByPk(1);
  }
  simulatePriceChangeProductFindByPk(models, productId) {
    return models.Product.findByPk(productId);
  }
  simulatePriceChangePosBusinessPolicyFindByPk(models) {
    return models.PosBusinessPolicy.findByPk(1);
  }
  listPriceRulesPosPriceRuleFindAndCountAll(models, productId, customerId, channel, warehouseId, active, limit, page) {
    return models.PosPriceRule.findAndCountAll({
        where: {
          ...(productId ? { productId } : {}),
          ...(customerId ? { customerId } : {}),
          ...(channel ? { channel } : {}),
          ...(warehouseId ? { warehouseId } : {}),
          ...(active === undefined ? {} : { active })
        },
        order: [['effectiveFrom', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  quoteCurrentPricesCustomerFindOne(models, customerId, requester) {
    return models.Customer.findOne({
          where: { id: customerId, salesmanId: requester.id, active: true }
        });
  }
  quoteCurrentPricesCondition(productIds, channel, customerId, warehouseId, models) {
    return {
        productIds,
        channel,
        customerId,
        warehouseId,
        model: models.PosPriceRule
      };
  }
  createPriceRuleProductFindByPk(models, input, transaction) {
    return models.Product.findByPk(input.productId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createPriceRuleCustomerFindByPk(models, input, transaction) {
    return models.Customer.findByPk(input.customerId, { transaction });
  }
  createPriceRuleInventoryWarehouseFindByPk2(models, input, transaction) {
    return models.InventoryWarehouse.findByPk(input.warehouseId, { transaction });
  }
  createPriceRulePosPriceRuleFindAll(models, input, transaction) {
    return models.PosPriceRule.findAll({
          where: {
            productId: input.productId,
            customerId: input.customerId ?? null,
            channel: input.channel,
            warehouseId: input.warehouseId ?? null,
            active: true
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createPriceRulePosPriceRuleCreate(models, input, actorId, transaction) {
    return models.PosPriceRule.create({
          id: randomUUID(),
          ...input,
          customerId: input.customerId ?? null,
          warehouseId: input.warehouseId ?? null,
          active: true,
          createdBy: actorId
        }, { transaction });
  }
  archivePriceRulePosPriceRuleFindByPk(models, id) {
    return models.PosPriceRule.findByPk(id);
  }
  enqueueOfflineSalePosOfflineSubmissionFindOne(models, userId, idempotencyKey) {
    return models.PosOfflineSubmission.findOne({ where: { userId, idempotencyKey } });
  }
  enqueueOfflineSalePosOfflineSubmissionCreate(models, userId, idempotencyKey, requestHash, value) {
    return models.PosOfflineSubmission.create({
          id: randomUUID(),
          userId,
          idempotencyKey,
          requestHash,
          payload: value,
          status: 'queued'
        });
  }
  enqueueOfflineSaleCondition(error) {
    return !(error instanceof UniqueConstraintError);
  }
  enqueueOfflineSalePosOfflineSubmissionFindOne2(models, userId, idempotencyKey) {
    return models.PosOfflineSubmission.findOne({ where: { userId, idempotencyKey } });
  }
  listOfflineSubmissionsPosOfflineSubmissionFindAndCountAll(models, where, limit, page) {
    return models.PosOfflineSubmission.findAndCountAll({
        where,
        include: [{ model: models.Sale, as: 'sale', required: false, attributes: ['id', 'status', 'paymentReference'] }],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  syncOfflineSubmissionPosOfflineSubmissionFindByPk3(models, id, transaction) {
    return models.PosOfflineSubmission.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  syncOfflineSubmissionPosOfflineSubmissionUpdate(models, sale, status, id) {
    return models.PosOfflineSubmission.update({
          saleId: sale.id,
          status,
          errorCode: sale.status === 'failed' ? 'PAYMENT_FAILED' : null,
          errorMessage: sale.failureReason ?? null
        }, { where: { id } });
  }
  syncOfflineSubmissionPosOfflineSubmissionFindByPk(models, id) {
    return models.PosOfflineSubmission.findByPk(id);
  }
  syncOfflineSubmissionPosOfflineSubmissionUpdate2(models, requiresReview, code, message, id) {
    return models.PosOfflineSubmission.update({
          status: requiresReview ? 'needs_review' : 'queued',
          errorCode: String(code).slice(0, 80),
          errorMessage: message
        }, { where: { id } });
  }
  syncOfflineSubmissionPosOfflineSubmissionFindByPk2(models, id) {
    return models.PosOfflineSubmission.findByPk(id);
  }
  importSettlementCsvPaymentSettlementImportCreate(models, sourceName, actorId, rows, transaction) {
    return models.PaymentSettlementImport.create({
          id: randomUUID(),
          sourceName,
          importedBy: actorId,
          importedAt: new Date(),
          rowCount: rows.length
        }, { transaction });
  }
  importSettlementCsvPaymentSettlementRowFindOne(models, row, transaction) {
    return models.PaymentSettlementRow.findOne({
                where: { externalReference: row.reference, status: 'matched' },
                transaction
              });
  }
  importSettlementCsvSaleFindOne(models, row, transaction) {
    return models.Sale.findOne({
            where: { [Op.or]: [{ paymentReference: row.reference }, { id: row.reference }] },
            transaction,
            lock: transaction.LOCK.SHARE
          });
  }
  importSettlementCsvPaymentSettlementRowBulkCreate(models, settlementRows, transaction) {
    return models.PaymentSettlementRow.bulkCreate(settlementRows, { transaction });
  }
  importSettlementCsvPaymentSettlementImportFindByPk(models, imported, transaction) {
    return models.PaymentSettlementImport.findByPk(imported.id, {
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction
        });
  }
  findExistingImportPaymentSettlementImportFindOne(models, idempotencyKey) {
    return models.PaymentSettlementImport.findOne({
        where: { providerSyncKey: idempotencyKey },
        include: [{ model: models.PaymentSettlementRow, as: 'rows' }]
      });
  }
  syncXenditSettlementsPaymentSettlementRowFindAll(models, providerTransactionIds) {
    return models.PaymentSettlementRow.findAll({
            where: { providerTransactionId: { [Op.in]: providerTransactionIds } },
            attributes: ['providerTransactionId']
          });
  }
  syncXenditSettlementsCondition(saleIds, referenceValues) {
    return [
        ...(saleIds.length ? [{ id: { [Op.in]: saleIds } }] : []),
        ...(referenceValues.length ? [{ paymentReference: { [Op.in]: referenceValues } }] : [])
      ];
  }
  syncXenditSettlementsSaleFindAll(models, lookupConditions) {
    return models.Sale.findAll({
            where: { [Op.or]: lookupConditions },
            attributes: ['id', 'status', 'paymentReference', 'total']
          });
  }
  persistPaymentSettlementImportFindOne(models, idempotencyKey, transaction) {
    return models.PaymentSettlementImport.findOne({
          where: { providerSyncKey: idempotencyKey },
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  persistPaymentSettlementImportCreate2(models, sourceName, idempotencyKey, requestHash, actorId, rows, matchedCount, transaction) {
    return models.PaymentSettlementImport.create({
          id: randomUUID(),
          sourceName,
          providerSyncKey: idempotencyKey,
          providerSyncHash: requestHash,
          importedBy: actorId,
          importedAt: new Date(),
          rowCount: rows.length,
          matchedCount,
          unmatchedCount: rows.length - matchedCount
        }, { transaction });
  }
  persistPaymentSettlementRowBulkCreate2(models, rows, imported, transaction) {
    return models.PaymentSettlementRow.bulkCreate(rows.map((row) => ({
          ...row,
          importId: imported.id
        })), { transaction });
  }
  persistPaymentSettlementImportFindByPk2(models, imported, transaction) {
    return models.PaymentSettlementImport.findByPk(imported.id, {
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction
        });
  }
  syncXenditSettlementsCondition2(error) {
    return !(error instanceof UniqueConstraintError);
  }
  listSettlementImportsPaymentSettlementImportFindAll(models) {
    return models.PaymentSettlementImport.findAll({
        include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
        order: [['importedAt', 'DESC']],
        limit: 100
      });
  }
}
