import { EmailOutbox } from '../config/models.js';
/**
 * Sequelize model code of sale-receipt-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SaleReceiptDataRepository {
  resendSaleReceiptEmailOutboxFindOne(saleId, transaction) {
    return EmailOutbox.findOne({ where: { saleId }, transaction, lock: transaction.LOCK.UPDATE });
  }
  resendSaleReceiptEmailOutboxCreate(saleId, recipient, payload, transaction) {
    return EmailOutbox.create({ saleId, recipient, payload }, { transaction });
  }
}
