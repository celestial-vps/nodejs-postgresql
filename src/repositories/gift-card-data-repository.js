import { randomUUID } from 'node:crypto';
import { PosGiftCard, PosGiftCardTransaction, Customer } from '../config/models.js';
/**
 * Sequelize model code of gift-card-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class GiftCardDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { PosGiftCard, PosGiftCardTransaction, Customer };
  issueCustomerFindByPk(customerModel, customerId, transaction) {
    return customerModel.findByPk(customerId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  issuePosGiftCardCreate(giftCardModel, hashCode, code, balance, customerId, expiresAt, createdBy, transaction) {
    return giftCardModel.create({
          id: randomUUID(),
          codeHash: hashCode(code),
          lastFour: code.slice(-4),
          initialBalance: balance,
          balance,
          customerId: customerId ?? null,
          expiresAt: expiresAt ?? null,
          status: 'active',
          createdBy
        }, { transaction });
  }
  issuePosGiftCardTransactionCreate(transactionModel, card, balance, createdBy, transaction) {
    return transactionModel.create({
          id: randomUUID(),
          giftCardId: card.id,
          transactionType: 'issue',
          amount: balance,
          balanceAfter: balance,
          saleId: null,
          createdBy,
          createdAt: new Date()
        }, { transaction });
  }
  lookupPosGiftCardFindOne(giftCardModel, hashCode, code) {
    return giftCardModel.findOne({
        where: { codeHash: hashCode(code.toUpperCase()) },
      });
  }
  listPosGiftCardFindAndCountAll(giftCardModel, limit, page) {
    return giftCardModel.findAndCountAll({
        attributes: { exclude: ['codeHash'] },
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  getHistoryPosGiftCardFindByPk(giftCardModel, id, transactionModel) {
    return giftCardModel.findByPk(id, {
        attributes: { exclude: ['codeHash'] },
        include: [{
          model: transactionModel,
          as: 'transactions',
          attributes: ['id', 'transactionType', 'amount', 'balanceAfter', 'saleId', 'saleReturnId', 'createdAt'],
          separate: true,
          order: [['createdAt', 'DESC']]
        }]
      });
  }
}
