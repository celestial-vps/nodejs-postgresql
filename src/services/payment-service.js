import { saleReceiptMapper } from '../mappers/sale-mapper.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { NotificationOutboxRepository } from '../repositories/notification-outbox-repository.js';
import { config } from '../config/env.js';
import { toCents } from '../utils/money.js';
import { publishPaymentStatus } from './payment-status-publisher.js';
import { AppError } from '../utils/errors.js';
import { postSaleJournal } from './accounting-service.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';
import { notificationRoutingService as defaultNotificationRouting } from './notification-routing-service.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { loyaltyPointsService as defaultLoyaltyPointsService } from './loyalty-points-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { PaymentDataRepository } from '../repositories/payment-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new PaymentDataRepository();
/** Outbox event type for a settled sale (routed to SALE_COMPLETED_TOPIC). */
export const SALE_COMPLETED_EVENT = 'pos.order.completed';

const sales = new SaleRepository();

export function createPaymentService(gateway, {
  onStatus = publishPaymentStatus,
  sequelizeClient,
  saleRepository = sales,
  inventory = defaultInventoryService,
  notificationRepository = new NotificationOutboxRepository(),
  accountingPoster = postSaleJournal,
  // Queues the sale journal for the accounting consumer instead of posting it inside the payment transaction.
  saleJournalDispatcher = (sale, transaction) => saleRepository.createOutboxEvent({
    aggregateId: sale.id,
    eventType: SALE_COMPLETED_EVENT,
    payload: { saleId: sale.id }
  }, transaction),
  loyaltyPolicyProvider = getPosBusinessPolicy,
  loyaltyPoints = defaultLoyaltyPointsService,
  storeCreditTransactionModel = PaymentDataRepository.models.CustomerStoreCreditTransaction,
  userNotificationModel = PaymentDataRepository.models.UserNotification,
  pushEnabled = Boolean(config.firebaseServiceAccount),
  notificationRouting = null
} = {}) {
  // Without an injected connection this is the real database, so use the configured routing rules.
  const routing = notificationRouting ?? (sequelizeClient === undefined
    ? defaultNotificationRouting
    : { isEnabled: async () => true });
  async function settle(saleId, result) {
    const processed = await new TransactionManager(sequelizeClient).run(async (transaction) => {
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
        await records.update(sale, {
          status: 'done',
          finishedAt: new Date(),
          paymentReference: result.reference ?? sale.paymentReference,
          ...(sale.channel === 'online' ? { amountPaid: sale.total, changeDue: '0.00' } : {}),
          loyaltyPointsEarned
        }, { transaction });
        if (sale.fulfillmentType !== 'counter' && sale.fulfillmentDetails) {
          await dataRepository.settleFulfillmentOrderCreate(sale, transaction);
        }
        // Credit (on_account) sales post synchronously: the journal also opens the receivable that the next
        // sale's credit-limit check reads, so it cannot lag behind. Other sales post asynchronously, so a closed
        // accounting period or an accounting outage cannot stop the cashier from taking payment.
        if (sale.paymentMethod === 'on_account') await accountingPoster(sale, transaction);
        else await saleJournalDispatcher(sale, transaction);
        if (sale.customerId) {
          const customer = await dataRepository.settleCustomerFindByPk(sale, transaction);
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
          await records.update(customer, { membershipTier }, { transaction });
        }
        status = 'done';
      } else {
        await inventory.releasePosSale({ saleId: sale.id, actorId: sale.userId }, transaction);
        await records.update(sale, {
          status: 'failed',
          finishedAt: new Date(),
          failureReason: String(result.reason ?? 'Payment declined').slice(0, 300)
        }, { transaction });
        if (sale.customerId && sale.loyaltyPointsRedeemed) {
          const customer = await dataRepository.settleCustomerFindByPk2(sale, transaction);
          await loyaltyPoints.restoreFailedRedemption({
            customer,
            saleId: sale.id,
            points: Number(sale.loyaltyPointsRedeemed),
            transaction
          });
        }
        if (sale.customerId && toCents(String(sale.storeCreditAmount ?? '0')) > 0) {
          const customer = await dataRepository.settleCustomerFindByPk3(sale, transaction);
          const amount = toCents(String(sale.storeCreditAmount));
          const balanceAfter = toCents(String(customer.storeCreditBalance ?? '0')) + amount;
          await records.update(customer, { storeCreditBalance: (balanceAfter / 100).toFixed(2) }, { transaction });
          await dataRepository.settleCustomerStoreCreditTransactionCreate(storeCreditTransactionModel, customer, amount, balanceAfter, sale, transaction);
        }
        if (sale.promotionId) {
          const promotion = await dataRepository.settlePosPromotionFindByPk(sale, transaction);
          if (promotion && promotion.redemptionCount > 0) await records.decrement(promotion, 'redemptionCount', { by: 1, transaction });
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
      const eventKey = status === 'done' ? 'payment.done' : 'payment.failed';
      const [pushRule, whatsappRule] = await Promise.all([
        pushEnabled ? routing.isEnabled(eventKey, 'push', transaction) : false,
        sale.customerWhatsappOptIn && sale.customerPhone ? routing.isEnabled(eventKey, 'whatsapp', transaction) : false
      ]);
      if (sale.userId) {
        await dataRepository.settleUserNotificationCreate(userNotificationModel, sale, status, transaction);
      }
      if (whatsappRule) {
        await notificationRepository.create({
          saleId: sale.id,
          channel: 'whatsapp',
          recipient: sale.customerPhone,
          payload: notificationPayload
        }, transaction);
      }
      if (pushRule) {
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
        return new TransactionManager(sequelizeClient).run(async (transaction) => {
          const sale = await saleRepository.findById(saleId, transaction, true);
          if (!sale) throw new Error(`Payment references unknown sale ${saleId}`);
          if (sale.status !== 'waiting') return { status: sale.status, saleId };
          if (paymentUrl || result.reference) await records.update(sale, {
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
