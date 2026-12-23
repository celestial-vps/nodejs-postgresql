import { Op, UniqueConstraintError } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { Customer, ProductWarrantyClaim, ProductWarrantyClaimEvent, Sale, SaleItem } from '../config/models.js';
/**
 * Sequelize model code of product-warranty-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ProductWarrantyDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Customer, ProductWarrantyClaim, ProductWarrantyClaimEvent, Sale, SaleItem };
  createProductWarrantyServiceCondition(saleModel, saleItemModel, customerModel, eventModel) {
    return [
    { model: saleModel, as: 'sale', attributes: ['id', 'createdAt'] },
    { model: saleItemModel, as: 'saleItem', attributes: ['productName', 'sku', 'warrantyDays'] },
    { model: customerModel, as: 'customer', attributes: ['id', 'name'] },
    { model: eventModel, as: 'history', separate: true, order: [['createdAt', 'ASC'], ['id', 'ASC']] }
  ];
  }
  getByIdProductWarrantyClaimFindByPk(claimModel, id, include, transaction) {
    return claimModel.findByPk(id, { include, transaction });
  }
  createMineCustomerFindOne(customerModel, userId) {
    return customerModel.findOne({ where: { userId, active: true } });
  }
  createMineProductWarrantyClaimFindOne(claimModel, idempotencyKey) {
    return claimModel.findOne({ where: { idempotencyKey } });
  }
  createMineSaleFindByPk(saleModel, input, transaction) {
    return saleModel.findByPk(input.saleId, {
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
  }
  createMineSaleItemFindOne(saleItemModel, input, sale, transaction) {
    return saleItemModel.findOne({
            where: { id: input.saleItemId, saleId: sale.id },
            transaction
          });
  }
  createMineProductWarrantyClaimFindAll(claimModel, saleItem, transaction) {
    return claimModel.findAll({
            where: { saleItemId: saleItem.id, status: { [Op.ne]: 'rejected' } },
            attributes: ['quantity'],
            transaction
          });
  }
  createMineProductWarrantyClaimCreate(claimModel, sale, saleItem, customer, input, idempotencyKey, fingerprint, clock, transaction) {
    return claimModel.create({
            id: randomUUID(),
            saleId: sale.id,
            saleItemId: saleItem.id,
            customerId: customer.id,
            quantity: input.quantity,
            idempotencyKey,
            requestHash: fingerprint,
            issueDescription: input.issueDescription,
            status: 'submitted',
            createdAt: clock(),
            updatedAt: clock()
          }, { transaction });
  }
  createMineProductWarrantyClaimEventCreate(eventModel, claim, userId, clock, transaction) {
    return eventModel.create({
            id: randomUUID(),
            claimId: claim.id,
            fromStatus: null,
            toStatus: 'submitted',
            note: null,
            actorId: userId,
            createdAt: clock()
          }, { transaction });
  }
  createMineCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  createMineProductWarrantyClaimFindOne2(claimModel, idempotencyKey) {
    return claimModel.findOne({ where: { idempotencyKey } });
  }
  listMineCustomerFindOne(customerModel, userId) {
    return customerModel.findOne({ where: { userId, active: true } });
  }
  listMineProductWarrantyClaimFindAndCountAll(claimModel, customer, include, limit, page) {
    return claimModel.findAndCountAll({
        where: { customerId: customer.id },
        include,
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  listAllProductWarrantyClaimFindAndCountAll(claimModel, status, include, limit, page) {
    return claimModel.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include,
        order: [['createdAt', 'ASC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  updateStatusProductWarrantyClaimFindByPk(claimModel, id, transaction) {
    return claimModel.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: claimModel }
        });
  }
  updateStatusProductWarrantyClaimEventCreate2(eventModel, claim, fromStatus, input, actorId, clock, transaction) {
    return eventModel.create({
          id: randomUUID(),
          claimId: claim.id,
          fromStatus,
          toStatus: input.status,
          note: input.resolutionNotes ?? null,
          actorId,
          createdAt: clock()
        }, { transaction });
  }
}
