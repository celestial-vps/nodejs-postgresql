import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { Sale, SaleItem, SaleReturn, SaleReturnLine, SaleVoidRequest, SaleVoidApprovalStep, PosTransactionReview, PosTransactionReviewEvent, User, InventoryEvent, InventoryMovement, InventorySerial, FulfillmentOrder, InventoryWarehouse } from '../config/models.js';
/**
 * Sequelize model code of pos-risk-control-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PosRiskControlDataRepository {
  static modelsDefaults = {
    Sale,
    SaleItem,
    SaleReturn,
    SaleReturnLine,
    SaleVoidRequest,
    SaleVoidApprovalStep,
    PosTransactionReview,
    PosTransactionReviewEvent,
    User,
    InventoryEvent,
    InventoryMovement,
    InventorySerial,
    FulfillmentOrder,
    InventoryWarehouse
  };
  assertSaleBranchAccessSaleFindByPk(models, saleId, transaction) {
    return models.Sale.findByPk(saleId, {
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'branchId'], required: false }],
      transaction
    });
  }
  loadSaleForVoidSaleFindByPk(models, saleId, transaction) {
    return models.Sale.findByPk(saleId, {
      include: [{ model: models.SaleItem, as: 'items' }],
      transaction,
      lock: transaction ? { level: transaction.LOCK.UPDATE, of: models.Sale } : undefined
    });
  }
  loadSaleForVoidSaleReturnFindOne(models, saleId, transaction) {
    return models.SaleReturn.findOne({
      where: { saleId },
      transaction,
      lock: transaction?.LOCK?.UPDATE
    });
  }
  loadSaleForVoidFulfillmentOrderFindOne(models, saleId, transaction) {
    return models.FulfillmentOrder.findOne({
      where: { saleId },
      transaction,
      lock: transaction?.LOCK?.UPDATE
    });
  }
  buildFullReturnInventoryEventFindOne(models, sale, transaction) {
    return models.InventoryEvent.findOne({
      where: { eventType: 'sale', reference: sale.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  buildFullReturnInventoryMovementFindAll(models, event, transaction) {
    return models.InventoryMovement.findAll({
      where: { eventId: event.id, itemType: 'product' },
      include: [{ model: models.InventorySerial, as: 'serial', attributes: ['serialNumber'] }],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  requestSaleVoidSaleVoidRequestFindOne(models, saleId, transaction) {
    return models.SaleVoidRequest.findOne({
          where: { saleId, status: 'pending' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  requestSaleVoidSaleVoidRequestCreate(models, saleId, reason, actor, transaction) {
    return models.SaleVoidRequest.create({
          id: randomUUID(),
          saleId,
          reason: reason.trim(),
          status: 'pending',
          requestedBy: actor.id
        }, { transaction });
  }
  listSaleVoidRequestsInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  listSaleVoidRequestsSaleVoidRequestFindAndCountAll(models, status, branchIds, warehouseIds, limit, page) {
    return models.SaleVoidRequest.findAndCountAll({
        ...(status === 'all' ? {} : { where: { status } }),
        include: [
          { model: models.Sale, as: 'sale', attributes: ['id', 'status', 'total', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, where: { warehouseId: { [Op.in]: warehouseIds } } } : {}) },
          { model: models.User, as: 'requester', attributes: ['id', 'name'] },
          { model: models.User, as: 'decider', attributes: ['id', 'name'], required: false },
          { model: models.User, as: 'firstApprover', attributes: ['id', 'name'], required: false }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  decideSaleVoidSaleVoidRequestFindByPk(models, id, transaction) {
    return models.SaleVoidRequest.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  decideSaleVoidSaleVoidApprovalStepCreate(models, request, actorId, decisionNote, transaction) {
    return models.SaleVoidApprovalStep.create({
            id: randomUUID(), requestId: request.id, step: 1, decision: 'approved',
            actorId, note: decisionNote.trim()
          }, { transaction });
  }
  decideSaleVoidFulfillmentOrderFindOne(models, sale, transaction) {
    return models.FulfillmentOrder.findOne({
            where: { saleId: sale.id },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  decideSaleVoidSaleVoidApprovalStepCreate2(models, request, approvalStep, status, actorId, decisionNote, transaction) {
    return models.SaleVoidApprovalStep.create({
          id: randomUUID(), requestId: request.id, step: Math.min(approvalStep + 1, 2), decision: status,
          actorId, note: decisionNote.trim()
        }, { transaction });
  }
  listAnomaliesInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  listAnomaliesCondition(branchIds, warehouseIds) {
    return Array.isArray(branchIds) ? { warehouseId: { [Op.in]: warehouseIds } } : {};
  }
  listAnomaliesSaleReturnFindAll(models, branchIds, saleScope) {
    return models.SaleReturn.findAll({
          include: [{ model: models.Sale, as: 'sale', attributes: ['id', 'total', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, where: saleScope } : {}) }],
          order: [['createdAt', 'DESC']],
          limit: 500
        });
  }
  listAnomaliesSaleVoidRequestFindAll(models, branchIds, saleScope) {
    return models.SaleVoidRequest.findAll({
          include: [{ model: models.Sale, as: 'sale', attributes: ['id', 'total', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, where: saleScope } : {}) }],
          order: [['createdAt', 'DESC']],
          limit: 500
        });
  }
  listAnomaliesSaleFindAll(models, branchIds, saleScope) {
    return models.Sale.findAll({
          where: { status: 'done', discountAmount: { [Op.gt]: 0 }, ...(Array.isArray(branchIds) ? saleScope : {}) },
          attributes: [
            'id', 'userId', 'subtotal', 'discountAmount', 'discountType', 'discountValue',
            'promotionId', 'couponCode', 'createdAt'
          ],
          order: [['createdAt', 'DESC']],
          limit: 1000
        });
  }
  listAnomaliesPosTransactionReviewFindAll(models, entries) {
    return models.PosTransactionReview.findAll({
        where: {
          [Op.or]: entries.map((entry) => ({ eventType: entry.eventType, eventId: entry.eventId }))
        }
      });
  }
  reviewAnomalyPosTransactionReviewFindOne(models, eventType, eventId, transaction) {
    return models.PosTransactionReview.findOne({
          where: { eventType, eventId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reviewAnomalyPosTransactionReviewCreate(models, eventType, eventId, status, note, actorId, transaction) {
    return models.PosTransactionReview.create({
            id: randomUUID(),
            eventType,
            eventId,
            status,
            note: note.trim(),
            reviewedBy: status === 'reviewed' ? actorId : null,
            reviewedAt: status === 'reviewed' ? new Date() : null
          }, { transaction });
  }
  reviewAnomalyPosTransactionReviewEventCreate(models, review, status, note, actorId, transaction) {
    return models.PosTransactionReviewEvent.create({
          id: randomUUID(),
          reviewId: review.id,
          status,
          note: note.trim(),
          actorId
        }, { transaction });
  }
}
