import { createHash, randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import { ProductRepository } from '../repositories/product-repository.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { calculateSale } from '../utils/money.js';
import { saleCreateMapper, saleItemCreateMapper } from '../mappers/sale-mapper.js';
import { AppError } from '../utils/errors.js';
import { config } from '../config/env.js';
import {
  CashierShift,
  Customer,
  LoyaltyTransaction,
  PosPriceRule,
  PosPromotion
} from '../config/models.js';
import { getPosAccountingSettings } from './accounting-service.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';
import { resolveCurrentPriceRules } from './pos-price-rules.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { fromCents, percentageBasisPoints, toCents } from '../utils/money.js';
import { Op } from 'sequelize';

const products = new ProductRepository();
const sales = new SaleRepository();

function requestFingerprint(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

export function createSaleService({
  sequelizeClient = sequelize,
  productRepository = products,
  saleRepository = sales,
  emailEnabled = Boolean(config.smtp),
  whatsAppEnabled = Boolean(config.whatsApp),
  taxRateProvider = getPosAccountingSettings,
  loyaltyPolicyProvider = getPosBusinessPolicy,
  inventory = defaultInventoryService,
  models = { CashierShift, Customer, LoyaltyTransaction, PosPriceRule, PosPromotion }
} = {}) {
  return {
    async createSale({ input, userId, requester, idempotencyKey }) {
      const fingerprint = requestFingerprint(input);
      if (idempotencyKey) {
        const existing = await saleRepository.findByIdempotencyKey(idempotencyKey);
        if (existing) {
          if (existing.userId && existing.userId !== userId) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another user');
          if (existing.requestHash !== fingerprint) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already used with a different request');
          return existing;
        }
      }
      if (input.customerEmail && !emailEnabled) {
        throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Receipt email is not configured');
      }
      if (input.whatsappOptIn && !whatsAppEnabled) {
        throw new AppError(503, 'WHATSAPP_NOT_CONFIGURED', 'WhatsApp notifications are not configured');
      }

      const quantities = new Map(input.items.map((item) => [item.productId, item.quantity]));
      try {
        return await sequelizeClient.transaction(async (transaction) => {
          let customer = null;
          if (input.customerId) {
            customer = await models.Customer.findByPk(input.customerId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!customer || !customer.active) throw new AppError(400, 'INVALID_CUSTOMER', 'Customer does not exist or is inactive');
            if (requester?.role === 'salesman' && customer.salesmanId !== requester.id) {
              throw new AppError(403, 'CUSTOMER_NOT_ASSIGNED', 'Customer is not assigned to this salesman');
            }
          }
          if (input.loyaltyPoints && !customer) {
            throw new AppError(400, 'LOYALTY_CUSTOMER_REQUIRED', 'A customer is required to redeem loyalty points');
          }
          if (input.loyaltyPoints > Number(customer?.loyaltyPoints ?? 0)) {
            throw new AppError(409, 'INSUFFICIENT_LOYALTY_POINTS', 'Customer does not have enough loyalty points');
          }
          let cashierShift = null;
          if (input.cashierShiftId) {
            cashierShift = await models.CashierShift.findOne({
              where: { id: input.cashierShiftId, userId, status: 'open' },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
            if (!cashierShift) throw new AppError(409, 'CASHIER_SHIFT_CLOSED', 'Selected cashier shift is not open for this user');
          }
          const productRows = await productRepository.findByIds([...quantities.keys()], transaction);
          if (productRows.length !== quantities.size) throw new AppError(400, 'INVALID_PRODUCT', 'One or more products do not exist');
          const productById = new Map(productRows.map((product) => [product.id, product]));
          for (const productId of quantities.keys()) {
            const product = productById.get(productId);
            if (!product.active) throw new AppError(409, 'PRODUCT_INACTIVE', `Product ${product.sku} is inactive`);
          }

          const now = new Date();
          const appliedPriceRules = models.PosPriceRule
            ? await resolveCurrentPriceRules({
                productIds: [...quantities.keys()],
                channel: input.channel ?? 'in_store',
                warehouseId: input.warehouseId,
                transaction,
                model: models.PosPriceRule,
                now
              })
            : new Map();
          const basePrices = new Map();
          for (const [productId, rule] of appliedPriceRules) basePrices.set(productId, rule.unitPrice);
          for (const productId of quantities.keys()) {
            if (!basePrices.has(productId)) basePrices.set(productId, productById.get(productId).salePrice);
          }
          const activeOffers = input.applyOffers === true
            ? await models.PosPromotion.findAll({
                where: {
                  active: true,
                  promotionType: 'fixed_price',
                  productId: { [Op.in]: [...quantities.keys()] },
                  startsAt: { [Op.lte]: now },
                  endsAt: { [Op.gt]: now }
                },
                transaction,
                lock: transaction.LOCK.UPDATE,
                order: [['value', 'ASC']]
              })
            : [];
          const effectivePrices = new Map();
          const appliedPromotions = new Map();
          for (const offer of activeOffers) {
            const product = productById.get(offer.productId);
            const basePrice = basePrices.get(offer.productId);
            const redemptionAvailable = !offer.maxRedemptions || offer.redemptionCount < offer.maxRedemptions;
            if (product && redemptionAvailable && Number(offer.value) < Number(basePrice) && !effectivePrices.has(product.id)) {
              effectivePrices.set(product.id, Number(offer.value).toFixed(2));
              appliedPromotions.set(product.id, offer);
            }
          }
          for (const [productId, basePrice] of basePrices) {
            if (!effectivePrices.has(productId)) effectivePrices.set(productId, basePrice);
          }
          let coupon = null;
          if (input.couponCode) {
            coupon = await models.PosPromotion.findOne({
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
            if (!coupon || (coupon.maxRedemptions && coupon.redemptionCount >= coupon.maxRedemptions)) {
              throw new AppError(409, 'COUPON_NOT_AVAILABLE', 'Coupon is invalid, expired or fully redeemed');
            }
            if (coupon.productId && !quantities.has(coupon.productId)) {
              throw new AppError(409, 'COUPON_PRODUCT_NOT_IN_CART', 'Coupon does not apply to items in this cart');
            }
          }
          const calculationItems = input.items.map((item) => ({
            ...item,
            salePrice: effectivePrices.get(item.productId) ?? basePrices.get(item.productId)
          }));
          const { taxRate } = await taxRateProvider(transaction);
          const effectiveSubtotalCents = calculationItems.reduce(
            (sum, item) => sum + toCents(String(item.salePrice)) * item.quantity, 0
          );
          let couponDiscountCents = 0;
          if (coupon) {
            const eligibleCents = calculationItems.reduce((sum, item) => {
              if (coupon.productId && coupon.productId !== item.productId) return sum;
              return sum + toCents(String(item.salePrice)) * item.quantity;
            }, 0);
            if (eligibleCents < toCents(String(coupon.minimumSubtotal))) {
              throw new AppError(409, 'COUPON_MINIMUM_NOT_MET', 'Cart does not meet the coupon minimum');
            }
            couponDiscountCents = coupon.promotionType === 'percent'
              ? Math.round(eligibleCents * percentageBasisPoints(String(coupon.value)) / 10000)
              : Math.min(eligibleCents, toCents(String(coupon.value)));
          }
          const loyaltyPolicy = input.loyaltyPoints ? await loyaltyPolicyProvider(transaction) : null;
          const pointDiscountCents = (input.loyaltyPoints ?? 0) *
            (loyaltyPolicy ? toCents(String(loyaltyPolicy.currencyPerPoint)) : 0);
          const requestedDiscount = input.discount?.type === 'percent'
            ? Math.round(effectiveSubtotalCents * percentageBasisPoints(String(input.discount.value)) / 10000)
            : toCents(String(input.discount?.value ?? '0'));
          if (requestedDiscount + couponDiscountCents + pointDiscountCents > effectiveSubtotalCents) {
            throw new AppError(409, 'DISCOUNT_EXCEEDS_SUBTOTAL', 'Discounts and loyalty redemption exceed the eligible subtotal');
          }
          const discountCents = requestedDiscount + couponDiscountCents + pointDiscountCents;
          const totals = calculateSale({
            items: calculationItems,
            discount: { type: 'amount', value: fromCents(discountCents) },
            taxRate,
            amountPaid: input.amountPaid
          });
          const grossSubtotalCents = input.items.reduce((sum, item) =>
            sum + toCents(String(basePrices.get(item.productId))) * item.quantity, 0);
          const offerSavingsCents = grossSubtotalCents - effectiveSubtotalCents;
          totals.subtotal = fromCents(grossSubtotalCents);
          totals.discountAmount = fromCents(toCents(totals.discountAmount) + offerSavingsCents);

          const saleId = randomUUID();
          const inventoryResult = await inventory.reservePosSale({
            saleId,
            items: input.items,
            actorId: userId,
            warehouseId: input.warehouseId
          }, transaction);

          const records = saleCreateMapper({
            input: {
              ...input,
              taxRate,
              cashierShiftId: cashierShift?.id,
              promotionId: coupon?.id,
              discount: { type: 'amount', value: fromCents(discountCents + offerSavingsCents) }
            },
            userId,
            idempotencyKey,
            requestHash: fingerprint,
            totals
          });
          records.sale.id = saleId;
          records.sale.warehouseId = inventoryResult.warehouseId;
          const sale = await saleRepository.createWithOutbox({
            ...records,
            items: saleItemCreateMapper(
              input.items,
              productById,
              inventoryResult.costByItemId,
              effectivePrices,
              appliedPromotions,
              appliedPriceRules
            )
          }, transaction);
          if (input.loyaltyPoints) {
            await customer.update({ loyaltyPoints: Number(customer.loyaltyPoints) - input.loyaltyPoints }, { transaction });
            await models.LoyaltyTransaction.create({
              customerId: customer.id,
              saleId,
              points: -input.loyaltyPoints,
              transactionType: 'redeem',
              description: `Redeemed at POS sale ${saleId}`
            }, { transaction });
          }
          if (coupon) await coupon.increment('redemptionCount', { by: 1, transaction });
          for (const offer of new Set(appliedPromotions.values())) {
            await offer.increment('redemptionCount', { by: 1, transaction });
          }
          return sale;
        });
      } catch (error) {
        if (idempotencyKey && error instanceof UniqueConstraintError) {
          const existing = await saleRepository.findByIdempotencyKey(idempotencyKey);
          if (existing) {
            if (existing.userId && existing.userId !== userId) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another user');
            if (existing.requestHash !== fingerprint) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already used with a different request');
            return existing;
          }
        }
        throw error;
      }
    },

    async getSale(id, requester) {
      const sale = await saleRepository.findById(id);
      if (!sale || (requester.role !== 'admin' && sale.userId !== requester.id)) {
        throw new AppError(404, 'SALE_NOT_FOUND', 'Transaction not found');
      }
      return sale;
    }
  };
}

const defaultSaleService = createSaleService();
export const createSale = (...args) => defaultSaleService.createSale(...args);
export const getSale = (...args) => defaultSaleService.getSale(...args);
