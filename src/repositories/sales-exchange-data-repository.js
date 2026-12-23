import { randomUUID } from 'node:crypto';
import { fromCents } from '../utils/money.js';
import { UniqueConstraintError } from 'sequelize';
import { Sale, SaleExchange } from '../config/models.js';
/**
 * Sequelize model code of sales-exchange-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SalesExchangeDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Sale, SaleExchange };
  mapExchangeSaleFindByPk(saleModel, row, transaction) {
    return saleModel.findByPk(row.replacementSaleId, {
      attributes: ['id', 'status', 'total'],
      transaction
    });
  }
  createSaleExchangeFindOne(exchangeModel, idempotencyKey) {
    return exchangeModel.findOne({ where: { idempotencyKey } });
  }
  createSaleExchangeFindOne3(exchangeModel, idempotencyKey, transaction) {
    return exchangeModel.findOne({
            where: { idempotencyKey },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createSaleFindByPk(saleModel, sourceSaleId, transaction) {
    return saleModel.findByPk(sourceSaleId, {
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
  }
  createSaleExchangeCreate(exchangeModel, sourceSaleId, saleReturn, replacementSale, idempotencyKey, requestHash, refundCents, actorId, transaction) {
    return exchangeModel.create({
            id: randomUUID(),
            sourceSaleId,
            saleReturnId: saleReturn.id,
            replacementSaleId: replacementSale.id,
            idempotencyKey,
            requestHash,
            refundAmount: fromCents(refundCents),
            storeCreditUsed: replacementSale.storeCreditAmount ?? '0.00',
            createdBy: actorId
          }, { transaction });
  }
  createCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  createSaleExchangeFindOne2(exchangeModel, idempotencyKey) {
    return exchangeModel.findOne({ where: { idempotencyKey } });
  }
}
