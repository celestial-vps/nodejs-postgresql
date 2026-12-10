import { randomUUID } from 'node:crypto';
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
import { loyaltyPointsService as defaultLoyaltyPointsService } from './loyalty-points-service.js';
import {
  Customer,
  CustomerStoreCreditTransaction,
  FulfillmentOrder,
  PosPromotion,
  UserNotification
} from '../config/models.js';

const sales = new SaleRepository();

export function createPaymentService(gateway, {
  onStatus = publishPaymentStatus,
  sequelizeClient = sequelize,
  saleRepository = sales,
  inventory = defaultInventoryService,
  notificationRepository = new NotificationOutboxRepository(),
  accountingPoster = postSaleJournal,
  loyaltyPolicyProvider = getPosBusinessPolicy,
  loyaltyPoints = defaultLoyaltyPointsService,
  storeCreditTransactionModel = CustomerStoreCreditTransaction,
  userNotificationModel = UserNotification,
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
          finishedAt: new Date(),
          paymentReference: result.reference ?? sale.paymentReference,
          ...(sale.channel === 'online' ? { amountPaid: sale.total, changeDue: '0.00' } : {}),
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
          const updatedPoints = loyaltyPointsEarned
            ? await loyaltyPoints.earn({
                customer,
                saleId: sale.id,
                points: loyaltyPointsEarned,
                transaction
              })
            : Number(customer.loyaltyPoints);
          const membershipTier = updatedPoints >= loyaltyPolicy.platinumTierPoints ? 'platinum'
            : updatedPoints >= loyaltyPolicy.goldTierPoints ? 'gold'
              : updatedPoints >= loyaltyPolicy.silverTierPoints ? 'silver'
                : 'standard';
          await customer.update({ membershipTier }, { transaction });
        }
        status = 'done';
      } else {
        await inventory.releasePosSale({ saleId: sale.id, actorId: sale.userId }, transaction);
        await sale.update({
          status: 'failed',
          finishedAt: new Date(),
          failureReason: String(result.reason ?? 'Payment declined').slice(0, 300)
        }, { transaction });
        if (sale.customerId && sale.loyaltyPointsRedeemed) {
          const customer = await Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
          await loyaltyPoints.restoreFailedRedemption({
            customer,
            saleId: sale.id,
            points: Number(sale.loyaltyPointsRedeemed),
            transaction
          });
        }
        if (sale.customerId && toCents(String(sale.storeCreditAmount ?? '0')) > 0) {
          const customer = await Customer.findByPk(sale.customerId, { transaction, lock: transaction.LOCK.UPDATE });
          const amount = toCents(String(sale.storeCreditAmount));
          const balanceAfter = toCents(String(customer.storeCreditBalance ?? '0')) + amount;
          await customer.update({ storeCreditBalance: (balanceAfter / 100).toFixed(2) }, { transaction });
          await storeCreditTransactionModel.create({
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
        if (sale.promotionId) {
          const promotion = await PosPromotion.findByPk(sale.promotionId, { transaction, lock: transaction.LOCK.UPDATE });
          if (promotion && promotion.redemptionCount > 0) await promotion.decrement('redemptionCount', { by: 1, transaction });
        }
        status = 'failed';
      }

      if (sale.customerEmail && (config.smtp || sale.channel !== 'online')) {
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
      if (sale.userId) {
        await userNotificationModel.create({
          userId: sale.userId,
          category: 'payment',
          title: status === 'done' ? 'Pembayaran berhasil' : 'Pembayaran gagal',
          body: status === 'done'
            ? `Pembayaran transaksi ${sale.id} sebesar Rp${sale.total} berhasil.`
            : `Pembayaran transaksi ${sale.id} gagal. Silakan periksa status pesanan Anda.`,
          data: { saleId: sale.id, status }
        }, { transaction });
      }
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
      const manualPosPayment = current.channel !== 'online' &&
        ['cash', 'qris', 'edc', 'gift_card', 'store_credit', 'on_account', 'mixed'].includes(current.paymentMethod);
      if (!manualPosPayment && (!gateway || typeof gateway.charge !== 'function')) {
        throw new Error('Payment gateway does not support synchronous charge processing');
      }

      const result = manualPosPayment
        ? { success: true }
        : await gateway.charge({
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
