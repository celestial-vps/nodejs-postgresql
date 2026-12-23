import { AccountingOpenItem } from '../config/models.js';
import { Op } from 'sequelize';
/**
 * Sequelize model code of customer-credit-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CustomerCreditDataRepository {
  assertCustomerCreditAvailableAccountingOpenItemFindAll(customer, transaction) {
    return AccountingOpenItem.findAll({
    where: {
      customerId: customer.id,
      kind: 'receivable',
      status: { [Op.in]: ['open', 'partial'] }
    },
    attributes: ['total', 'settledAmount'],
    transaction
  });
  }
}
