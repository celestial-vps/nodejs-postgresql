import { createHash, randomUUID } from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { fromCents } from '../utils/money.js';
import { CashierShift, Customer, CustomerStoreCreditTransaction, PosPriceRule, PosPromotion, PosGiftCard, PosGiftCardTransaction, User, UserNotification } from '../config/models.js';
/**
 * Sequelize model code of sale-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SaleDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { UserNotification };
  static modelsDefaults = {
    CashierShift, Customer, CustomerStoreCreditTransaction, PosPriceRule, PosPromotion,
    PosGiftCard, PosGiftCardTransaction, User
  };
  executeCustomerFindOne(models, userId, transaction) {
    return models.Customer.findOne({
              where: { userId, active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeCustomerFindByPk(models, input, transaction) {
    return models.Customer.findByPk(input.customerId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  executePosGiftCardFindOne(models, input, transaction) {
    return models.PosGiftCard.findOne({
              where: {
                codeHash: createHash('sha256').update(input.giftCardCode.toUpperCase()).digest('hex')
              },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeCashierShiftFindOne(models, input, userId, transaction) {
    return models.CashierShift.findOne({
              where: { id: input.cashierShiftId, userId, status: 'open' },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeCondition(quantities, input, customer, transaction, models, now) {
    return {
                productIds: [...quantities.keys()],
                channel: input.channel ?? 'in_store',
                customerId: customer?.id ?? input.customerId,
                warehouseId: input.warehouseId,
                transaction,
                model: models.PosPriceRule,
                now
              };
  }
  executePosPromotionFindAll(models, quantities, now, transaction) {
    return models.PosPromotion.findAll({
                where: {
                  active: true,
                  [Op.or]: [
                    { promotionType: 'fixed_price', productId: { [Op.in]: [...quantities.keys()] } },
                    { promotionType: 'bundle_amount' }
                  ],
                  startsAt: { [Op.lte]: now },
                  endsAt: { [Op.gt]: now }
                },
                transaction,
                lock: transaction.LOCK.UPDATE,
                order: [['value', 'ASC'], ['id', 'ASC']]
              });
  }
  executePosPromotionFindOne(models, input, now, transaction) {
    return models.PosPromotion.findOne({
              where: {
                code: input.couponCode,
                active: true,
                promotionType: { [Op.in]: ['percent', 'amount'] },
                startsAt: { [Op.lte]: now },
                endsAt: { [Op.gt]: now }
              },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeUserFindByPk(models, userId, transaction) {
    return models.User?.findByPk(userId, {
            attributes: ['maxTransactionAmount'], transaction
          });
  }
  executeUserNotificationCreate(userNotificationModel, customer, sale, transaction) {
    return userNotificationModel.create({
              userId: customer.userId,
              category: 'order',
              title: 'Pesanan diterima',
              body: `Pesanan ${sale.id} diterima dan menunggu konfirmasi pembayaran.`,
              data: { saleId: sale.id, status: sale.status }
            }, { transaction });
  }
  executePosGiftCardTransactionCreate(models, giftCard, giftCardAmountCents, balanceAfter, saleId, userId, transaction) {
    return models.PosGiftCardTransaction.create({
              id: randomUUID(),
              giftCardId: giftCard.id,
              transactionType: 'redeem',
              amount: fromCents(giftCardAmountCents),
              balanceAfter: fromCents(balanceAfter),
              saleId,
              createdBy: userId
            }, { transaction });
  }
  executeCustomerStoreCreditTransactionCreate(models, customer, storeCreditAmountCents, balanceAfter, saleId, userId, transaction) {
    return models.CustomerStoreCreditTransaction.create({
              id: randomUUID(),
              customerId: customer.id,
              transactionType: 'redeem',
              amount: fromCents(storeCreditAmountCents),
              balanceAfter: fromCents(balanceAfter),
              saleId,
              createdBy: userId,
              createdAt: new Date()
            }, { transaction });
  }
  createSaleCondition(idempotencyKey, error) {
    return idempotencyKey && error instanceof UniqueConstraintError;
  }
}
