import { FulfillmentOrder, Customer, PosPromotion, CustomerStoreCreditTransaction, UserNotification } from '../config/models.js';
import { randomUUID } from 'node:crypto';
/**
 * Sequelize model code of payment-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PaymentDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { CustomerStoreCreditTransaction, UserNotification };
  settleFulfillmentOrderCreate(sale, transaction) {
    return FulfillmentOrder.create({
            saleId: sale.id,
            fulfillmentType: sale.fulfillmentType,
            ...sale.fulfillmentDetails,
            createdBy: sale.userId
          }, { transaction });
  }
  settleCustomerFindByPk(sale, transaction) {
    return Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  settleCustomerFindByPk2(sale, transaction) {
    return Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  settleCustomerFindByPk3(sale, transaction) {
    return Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  settleCustomerStoreCreditTransactionCreate(storeCreditTransactionModel, customer, amount, balanceAfter, sale, transaction) {
    return storeCreditTransactionModel.create({
            id: randomUUID(),
            customerId: customer.id,
            transactionType: 'reverse',
            amount: (amount / 100).toFixed(2),
            balanceAfter: (balanceAfter / 100).toFixed(2),
            saleId: sale.id,
            createdBy: sale.userId,
            createdAt: new Date()
          }, { transaction });
  }
  settlePosPromotionFindByPk(sale, transaction) {
    return PosPromotion.findByPk(sale.promotionId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  settleUserNotificationCreate(userNotificationModel, sale, status, transaction) {
    return userNotificationModel.create({
          userId: sale.userId,
          category: 'payment',
          title: status === 'done' ? 'Pembayaran berhasil' : 'Pembayaran gagal',
          body: status === 'done'
            ? `Pembayaran transaksi ${sale.id} sebesar Rp${sale.total} berhasil.`
            : `Pembayaran transaksi ${sale.id} gagal. Silakan periksa status pesanan Anda.`,
          data: { saleId: sale.id, status }
        }, { transaction });
  }
}
