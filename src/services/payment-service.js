import { sequelize } from '../config/database.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { NotificationOutboxRepository } from '../repositories/notification-outbox-repository.js';
import { saleReceiptMapper } from '../mappers/sale-mapper.js';
import { config } from '../config/env.js';
import { toCents } from '../utils/money.js';
import { publishPaymentStatus } from './payment-status-publisher.js';
import { AppError } from '../utils/errors.js';
import { postSaleJournal } from './accounting-service.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { Customer, FulfillmentOrder, LoyaltyTransaction, PosPromotion } from '../config/models.js';

const sales = new SaleRepository();

export function createPaymentService(gateway, {
  onStatus = publishPaymentStatus,
  sequelizeClient = sequelize,
  saleRepository = sales,
  inventory = defaultInventoryService,
  notificationRepository = new NotificationOutboxRepository(),
  accountingPoster = postSaleJournal,
  loyaltyPolicyProvider = getPosBusinessPolicy,
  pushEnabled = Boolean(config.firebaseServiceAccount)
} = {}) {
  async function settle(saleId, result) {
    const processed = await sequelizeClient.transaction(async (transaction) => {
      const sale = await saleRepository.findById(saleId, transaction, true);
      if (!sale) throw new Error(`Payment references unknown sale ${saleId}`);
      if (sale.status !== 'waiting') return { status: sale.status, saleId, changed: false };
      let status;
      if (result.success) {
        await inventory.completePosSale({ saleId: sale.id }, transaction);
        const loyaltyPolicy = sale.customerId ? await loyaltyPolicyProvider(transaction) : null;
        const loyaltyPointsEarned = loyaltyPolicy
          ? Math.floor(toCents(String(sale.total)) / toCents(String(loyaltyPolicy.spendPerEarnedPoint)))
          : 0;
        await sale.update({
          status: 'done',
          paymentReference: result.reference ?? sale.paymentReference,
          loyaltyPointsEarned
        }, { transaction });
        if (sale.fulfillmentType !== 'counter' && sale.fulfillmentDetails) {
          await FulfillmentOrder.create({
            saleId: sale.id,
            fulfillmentType: sale.fulfillmentType,
            ...sale.fulfillmentDetails,
            createdBy: sale.userId
          }, { transaction });
        }
        await accountingPoster(sale, transaction);
        if (sale.customerId) {
          const customer = await Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
          const updatedPoints = Number(customer.loyaltyPoints) + loyaltyPointsEarned;
          const membershipTier = updatedPoints >= loyaltyPolicy.platinumTierPoints ? 'platinum'
            : updatedPoints >= loyaltyPolicy.goldTierPoints ? 'gold'
              : updatedPoints >= loyaltyPolicy.silverTierPoints ? 'silver'
                : 'standard';
          await customer.update({ loyaltyPoints: updatedPoints, membershipTier }, { transaction });
          if (loyaltyPointsEarned) {
            await LoyaltyTransaction.create({
              customerId: customer.id,
              saleId: sale.id,
              points: loyaltyPointsEarned,
              transactionType: 'earn',
              description: `Earned from POS sale ${sale.id}`
            }, { transaction });
          }
        }
        status = 'done';
      } else {
        await inventory.releasePosSale({ saleId: sale.id, actorId: sale.userId }, transaction);
        await sale.update({
          status: 'failed',
          failureReason: String(result.reason ?? 'Payment declined').slice(0, 300)
        }, { transaction });
        if (sale.customerId && sale.loyaltyPointsRedeemed) {
          const customer = await Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
          const updatedPoints = Number(customer.loyaltyPoints) + Number(sale.loyaltyPointsRedeemed);
          await customer.update({ loyaltyPoints: updatedPoints }, { transaction });
          await LoyaltyTransaction.create({
            customerId: customer.id,
            saleId: sale.id,
            points: Number(sale.loyaltyPointsRedeemed),
            transactionType: 'reverse',
            description: `Reversed redemption after failed POS sale ${sale.id}`
          }, { transaction });
        }
        if (sale.promotionId) {
          const promotion = await PosPromotion.findByPk(sale.promotionId, { transaction, lock: transaction.LOCK.UPDATE });
          if (promotion && promotion.redemptionCount > 0) await promotion.decrement('redemptionCount', { by: 1, transaction });
        }
        status = 'failed';
      }

      if (sale.customerEmail) {
        await saleRepository.createReceiptOutbox({
          saleId: sale.id,
          ...saleReceiptMapper(sale)
        }, transaction);
      }
      const notificationPayload = {
        saleId: sale.id,
        status,
        total: String(sale.total)
      };
      if (sale.customerWhatsappOptIn && sale.customerPhone) {
        await notificationRepository.create({
          saleId: sale.id,
          channel: 'whatsapp',
          recipient: sale.customerPhone,
          payload: notificationPayload
        }, transaction);
      }
      if (pushEnabled) {
        await notificationRepository.create({
          saleId: sale.id,
          userId: sale.userId,
          channel: 'push',
          payload: notificationPayload
        }, transaction);
      }
      return {
        status,
        saleId,
        changed: true,
        ...(status === 'done' && result.reference ? { reference: result.reference } : {})
      };
    });
    if (processed.changed) {
      const current = await saleRepository.findById(saleId);
      const { changed, ...event } = processed;
      await onStatus({ ...event, userId: current?.userId });
    }
    const { changed, ...settlement } = processed;
    return settlement;
  }

  return {
    async process({ saleId }) {
      const current = await saleRepository.findById(saleId);
      if (!current) throw new Error(`Payment references unknown sale ${saleId}`);
      if (current.status !== 'waiting') return { status: current.status, saleId };
      if (!gateway || typeof gateway.charge !== 'function') {
        throw new Error('Payment gateway does not support synchronous charge processing');
      }

      const result = await gateway.charge({
        saleId,
        amount: current.total,
        idempotencyKey: saleId,
        payerEmail: current.customerEmail
      });
      if (result?.pending === true) {
        let paymentUrl;
        if (result.paymentUrl) {
          const parsedUrl = new URL(result.paymentUrl);
          if (parsedUrl.protocol !== 'https:') throw new Error('Payment gateway returned an insecure payment URL');
          paymentUrl = parsedUrl.toString();
        }
        return sequelizeClient.transaction(async (transaction) => {
          const sale = await saleRepository.findById(saleId, transaction, true);
          if (!sale) throw new Error(`Payment references unknown sale ${saleId}`);
          if (sale.status !== 'waiting') return { status: sale.status, saleId };
          if (paymentUrl || result.reference) await sale.update({
            ...(paymentUrl ? { paymentUrl } : {}),
            ...(result.reference ? { paymentReference: result.reference } : {})
          }, { transaction });
          return {
            status: 'waiting',
            saleId,
            ...(paymentUrl ? { paymentUrl } : {}),
            ...(result.reference ? { reference: result.reference } : {})
          };
        });
      }
      if (!result || typeof result.success !== 'boolean') {
        throw new Error('Payment gateway returned an invalid charge result');
      }

      return settle(saleId, result);
    },

    async processWebhook({ saleId, status, paidAmount, currency = 'IDR', reason }) {
      if (!['PAID', 'EXPIRED', 'FAILED'].includes(status)) {
        throw new AppError(400, 'UNSUPPORTED_PAYMENT_STATUS', 'Unsupported Xendit invoice status');
      }
      if (currency !== 'IDR') {
        throw new AppError(409, 'PAYMENT_CURRENCY_MISMATCH', 'Xendit payment currency does not match IDR');
      }
      const current = await saleRepository.findById(saleId);
      if (!current) throw new AppError(404, 'SALE_NOT_FOUND', 'Webhook references an unknown sale');
      if (status === 'PAID' && paidAmount !== undefined) {
        let callbackAmount;
        try {
          callbackAmount = toCents(String(paidAmount));
        } catch {
          throw new AppError(400, 'INVALID_PAYMENT_AMOUNT', 'Xendit paid amount is invalid');
        }
        if (callbackAmount !== toCents(String(current.total))) {
          throw new AppError(409, 'PAYMENT_MISMATCH', 'Xendit paid amount does not match the sale total');
        }
      }
      return settle(saleId, {
        success: status === 'PAID',
        reason: reason ?? (status === 'EXPIRED' ? 'Xendit invoice expired' : 'Xendit payment failed')
      });
    }
  };
}
