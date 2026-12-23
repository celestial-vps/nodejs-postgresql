import { CustomerStoreCreditTransaction, LoyaltyTransaction } from '../config/models.js';
/**
 * Sequelize model code of customer-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CustomerDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { CustomerStoreCreditTransaction, LoyaltyTransaction };
  getMyStoreCreditHistoryCustomerStoreCreditTransactionFindAll(storeCreditTransactionModel, customer) {
    return storeCreditTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'amount', 'balanceAfter', 'saleId', 'saleReturnId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
  }
  getMyLoyaltyHistoryLoyaltyTransactionFindAll(loyaltyTransactionModel, customer) {
    return loyaltyTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'points', 'description', 'saleId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
  }
}
