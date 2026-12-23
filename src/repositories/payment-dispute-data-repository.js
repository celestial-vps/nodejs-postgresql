import { randomUUID } from 'node:crypto';
import { PaymentDispute, PaymentDisputeEvent, Sale } from '../config/models.js';
/**
 * Sequelize model code of payment-dispute-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PaymentDisputeDataRepository {
  static modelsDefaults = { PaymentDispute, PaymentDisputeEvent, Sale };
  createPaymentDisputeServiceCondition(models) {
    return [{ model: models.PaymentDisputeEvent, as: 'history' }];
  }
  listPaymentDisputeFindAndCountAll(models, status, withHistory, limit, page) {
    return models.PaymentDispute.findAndCountAll({
        ...(status ? { where: { status } } : {}),
        include: withHistory,
        order: [
          ['responseDueAt', 'ASC'],
          ['createdAt', 'DESC'],
          [{ model: models.PaymentDisputeEvent, as: 'history' }, 'createdAt', 'ASC']
        ],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createSaleFindByPk(models, input, transaction) {
    return models.Sale.findByPk(input.saleId, { transaction, lock: transaction.LOCK.SHARE });
  }
  createPaymentDisputeCreate(models, input, actorId, transaction) {
    return models.PaymentDispute.create({
          id: randomUUID(),
          ...input,
          status: 'open',
          createdBy: actorId,
          updatedBy: actorId
        }, { transaction });
  }
  createPaymentDisputeEventCreate(models, dispute, input, actorId, transaction) {
    return models.PaymentDisputeEvent.create({
          id: randomUUID(),
          disputeId: dispute.id,
          eventType: 'created',
          status: 'open',
          note: input.evidenceSummary,
          actorId,
          createdAt: new Date()
        }, { transaction });
  }
  createPaymentDisputeFindByPk(models, dispute, withHistory, transaction) {
    return models.PaymentDispute.findByPk(dispute.id, {
          include: withHistory,
          transaction
        });
  }
  changeStatusPaymentDisputeFindByPk2(models, id, transaction) {
    return models.PaymentDispute.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  changeStatusPaymentDisputeEventCreate2(models, dispute, previousStatus, status, resolutionNote, actorId, transaction) {
    return models.PaymentDisputeEvent.create({
          id: randomUUID(),
          disputeId: dispute.id,
          eventType: 'status_changed',
          previousStatus,
          status,
          note: resolutionNote?.trim() || null,
          actorId,
          createdAt: new Date()
        }, { transaction });
  }
  changeStatusPaymentDisputeFindByPk3(models, dispute, withHistory, transaction) {
    return models.PaymentDispute.findByPk(dispute.id, {
          include: withHistory,
          transaction
        });
  }
}
