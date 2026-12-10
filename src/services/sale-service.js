import { createHash, randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import { logger } from '../config/logger.js';
import { ProductRepository } from '../repositories/product-repository.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { calculateSale } from '../utils/money.js';
import { saleCreateMapper, saleItemCreateMapper } from '../mappers/sale-mapper.js';
import { AppError } from '../utils/errors.js';
import { config } from '../config/env.js';
import {
  CashierShift,
  Customer,
  CustomerStoreCreditTransaction,
  PosPriceRule,
  PosPromotion,
  PosGiftCard,
  PosGiftCardTransaction,
  UserNotification,
  User
} from '../config/models.js';
import { getPosAccountingSettings } from './accounting-service.js';
import { assertCustomerCreditAvailable } from './customer-credit-service.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';
import { resolveCurrentPriceRules } from './pos-price-rules.js';
import { posMerchandisingService as defaultPosMerchandisingService } from './pos-merchandising-service.js';
import { loyaltyPointsService as defaultLoyaltyPointsService } from './loyalty-points-service.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { inventoryAlertService as defaultInventoryAlertService } from './inventory-alert-service.js';
import { storeShippingService as defaultStoreShippingService } from './store-shipping-service.js';
import { fromCents, percentageBasisPoints, toCents } from '../utils/money.js';
import { Op } from 'sequelize';

const products = new ProductRepository();
const sales = new SaleRepository();

function requestFingerprint(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

function selectPromotions({ offers, quantities, basePrices, productsById, coupon }) {
  const eligible = offers.filter((offer) => {
    if (offer.maxRedemptions && offer.redemptionCount >= offer.maxRedemptions) return false;
    if (offer.promotionType === 'bundle_amount') {
      return Array.isArray(offer.bundleItems) && offer.bundleItems.length > 0 &&
        offer.bundleItems.every((item) =>
          productsById.has(item.productId) && (quantities.get(item.productId) ?? 0) >= item.quantity);
    }
    const product = productsById.get(offer.productId);
    const basePrice = basePrices.get(offer.productId);
    return product && toCents(String(offer.value)) < toCents(String(basePrice));
  });
  const bundleCount = (bundle) => Math.min(...bundle.bundleItems.map((item) =>
    Math.floor((quantities.get(item.productId) ?? 0) / item.quantity)));
  const bundleSavings = (bundle) => {
    const count = bundleCount(bundle);
    const eligibleSubtotal = bundle.bundleItems.reduce((sum, item) =>
      sum + toCents(String(basePrices.get(item.productId))) * item.quantity * count, 0);
    return Math.min(toCents(String(bundle.value)) * count, eligibleSubtotal);
  };
  const savings = (offer) =>
    (toCents(String(basePrices.get(offer.productId))) - toCents(String(offer.value))) *
    quantities.get(offer.productId);
  const bestByProduct = (promotions) => {
    const best = new Map();
    for (const offer of promotions) {
      const current = best.get(offer.productId);
      if (!current || savings(offer) > savings(current) ||
          (savings(offer) === savings(current) && offer.id.localeCompare(current.id) < 0)) {
        best.set(offer.productId, offer);
      }
    }
    return [...best.values()];
  };
  const sumSavings = (promotions) => promotions.reduce((sum, offer) => sum + savings(offer), 0);
  const discountForCoupon = (candidate, prices) => {
    const eligibleSubtotal = [...quantities].reduce((sum, [productId, quantity]) => {
      if (candidate.productId && candidate.productId !== productId) return sum;
      return sum + toCents(String(prices.get(productId))) * quantity;
    }, 0);
    if (eligibleSubtotal < toCents(String(candidate.minimumSubtotal))) return null;
    return candidate.promotionType === 'percent'
      ? Math.round(eligibleSubtotal * percentageBasisPoints(String(candidate.value)) / 10000)
      : Math.min(eligibleSubtotal, toCents(String(candidate.value)));
  };

  const compatibleOffers = bestByProduct(eligible.filter((offer) =>
    offer.promotionType === 'fixed_price' && offer.stackable));
  const choices = [{
    offers: compatibleOffers,
    coupon: null,
    bundle: null,
    discountCents: sumSavings(compatibleOffers)
  }];
  for (const offer of eligible.filter((candidate) =>
    candidate.promotionType === 'fixed_price' && !candidate.stackable)) {
    choices.push({ offers: [offer], coupon: null, bundle: null, discountCents: savings(offer) });
  }
  for (const bundle of eligible.filter((candidate) => candidate.promotionType === 'bundle_amount')) {
    choices.push({ offers: [], coupon: null, bundle, discountCents: bundleSavings(bundle) });
  }
  if (coupon) {
    const couponAloneDiscount = discountForCoupon(coupon, basePrices);
    if (couponAloneDiscount === null) {
      throw new AppError(409, 'COUPON_MINIMUM_NOT_MET', 'Cart does not meet the coupon minimum');
    }
    choices.push({ offers: [], coupon, bundle: null, discountCents: couponAloneDiscount });
    if (coupon.stackable && compatibleOffers.length) {
      const pricesAfterOffers = new Map(basePrices);
      for (const offer of compatibleOffers) pricesAfterOffers.set(offer.productId, offer.value);
      const stackedCouponDiscount = discountForCoupon(coupon, pricesAfterOffers);
      if (stackedCouponDiscount !== null) {
        choices.push({
          offers: compatibleOffers,
          coupon,
          bundle: null,
          discountCents: sumSavings(compatibleOffers) + stackedCouponDiscount
        });
      }
    }
  }

  return choices.reduce((best, choice) =>
    choice.discountCents > best.discountCents ? choice : best, choices[0]);
}

export function createSaleService({
  sequelizeClient = sequelize,
  productRepository = products,
  saleRepository = sales,
  emailEnabled = Boolean(config.smtp),
  whatsAppEnabled = Boolean(config.whatsApp),
  taxRateProvider = getPosAccountingSettings,
  loyaltyPolicyProvider = getPosBusinessPolicy,
  loyaltyPoints = defaultLoyaltyPointsService,
  inventory = defaultInventoryService,
  inventoryAlerts = defaultInventoryAlertService,
  shipping = defaultStoreShippingService,
  merchandising = defaultPosMerchandisingService,
  userNotificationModel = UserNotification,
  models = {
    CashierShift, Customer, CustomerStoreCreditTransaction, PosPriceRule, PosPromotion,
    PosGiftCard, PosGiftCardTransaction, User
  }
} = {}) {
  return {
    async createSale({ input, userId, requester, idempotencyKey, transaction: parentTransaction }) {
      if (input.channel === 'online' && requester?.role !== 'customer') {
        throw new AppError(403, 'ONLINE_CUSTOMER_REQUIRED', 'Online checkout requires a customer account');
      }
      const fingerprint = requestFingerprint(input);
      if (idempotencyKey) {
        const existing = await saleRepository.findByIdempotencyKey(idempotencyKey);
        if (existing) {
          if (existing.userId && existing.userId !== userId) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key belongs to another user');
          if (existing.requestHash !== fingerprint) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already used with a different request');
          return existing;
        }
      }
      if (input.customerEmail && !emailEnabled && input.channel !== 'online') {
        throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Receipt email is not configured');
      }
      if (input.whatsappOptIn && !whatsAppEnabled) {
        throw new AppError(503, 'WHATSAPP_NOT_CONFIGURED', 'WhatsApp notifications are not configured');
      }

      const quantities = new Map(input.items.map((item) => [item.productId, item.quantity]));
      try {
        const execute = async (transaction) => {
          let customer = null;
          if (requester?.role === 'customer') {
            customer = await models.Customer.findOne({
              where: { userId, active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
            if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
            if (input.customerId && input.customerId !== customer.id) {
              throw new AppError(403, 'CUSTOMER_PROFILE_MISMATCH', 'Customer account cannot use another customer profile');
            }
            input.customerId = customer.id;
            input.customerEmail = customer.email;
            input.customerPhone = customer.phone;
          }
          if (input.customerId) {
            customer ??= await models.Customer.findByPk(input.customerId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!customer || !customer.active) throw new AppError(400, 'INVALID_CUSTOMER', 'Customer does not exist or is inactive');
            if (requester?.role === 'salesman' && customer.salesmanId !== requester.id) {
              throw new AppError(403, 'CUSTOMER_NOT_ASSIGNED', 'Customer is not assigned to this salesman');
            }
          }
          let giftCard = null;
          if (input.giftCardCode) {
            giftCard = await models.PosGiftCard.findOne({
              where: {
                codeHash: createHash('sha256').update(input.giftCardCode.toUpperCase()).digest('hex')
              },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
            if (!giftCard || giftCard.status !== 'active' ||
                Number(giftCard.balance) <= 0 ||
                (giftCard.expiresAt && new Date(giftCard.expiresAt) <= new Date())) {
              throw new AppError(409, 'GIFT_CARD_UNAVAILABLE', 'Gift card tidak ditemukan, tidak aktif, atau sudah kedaluwarsa');
            }
          }
          if (input.paymentMethod === 'gift_card' && !giftCard) {
            throw new AppError(400, 'GIFT_CARD_REQUIRED', 'Kode gift card diperlukan untuk metode pembayaran ini');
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
          const merchandisingStatuses = await merchandising.assertCheckoutProducts(
            [...quantities.keys()], input.warehouseId, transaction, quantities
          );

          const now = new Date();
          const appliedPriceRules = models.PosPriceRule
            ? await resolveCurrentPriceRules({
                productIds: [...quantities.keys()],
                channel: input.channel ?? 'in_store',
                customerId: customer?.id ?? input.customerId,
                warehouseId: input.warehouseId,
                transaction,
                model: models.PosPriceRule,
                now
              })
            : new Map();
          for (const [productId, rule] of appliedPriceRules) {
            if (quantities.get(productId) < (rule.minimumQuantity ?? 1)) {
              throw new AppError(409, 'MINIMUM_ORDER_QUANTITY_NOT_MET', `Jumlah minimum untuk ${productById.get(productId).name} adalah ${rule.minimumQuantity}`);
            }
          }
          const basePrices = new Map();
          for (const [productId, rule] of appliedPriceRules) basePrices.set(productId, rule.unitPrice);
          for (const productId of quantities.keys()) {
            const product = productById.get(productId);
            const merchandisingStatus = merchandisingStatuses.get(String(productId).toLowerCase());
            const regularPrice = Number(merchandisingStatus?.markdownPrice);
            if (merchandisingStatus?.status === 'clearance' && regularPrice > 0) {
              const currentPrice = Number(basePrices.get(productId) ?? product.salePrice);
              basePrices.set(productId, Math.min(currentPrice, regularPrice).toFixed(2));
            } else if (!basePrices.has(productId)) {
              basePrices.set(productId, product.salePrice);
            }
          }
          const activeOffers = input.applyOffers === true
            ? await models.PosPromotion.findAll({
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
              })
            : [];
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
          const promotionSelection = selectPromotions({
            offers: activeOffers,
            quantities,
            basePrices,
            productsById: productById,
            coupon
          });
          const selectedOffers = promotionSelection.offers;
          const selectedCoupon = promotionSelection.coupon;
          const selectedBundle = promotionSelection.bundle;
          const effectivePrices = new Map(basePrices);
          const appliedPromotions = new Map();
          for (const offer of selectedOffers) {
            effectivePrices.set(offer.productId, Number(offer.value).toFixed(2));
            appliedPromotions.set(offer.productId, offer);
          }
          const calculationItems = input.items.map((item) => ({
            ...item,
            salePrice: effectivePrices.get(item.productId) ?? basePrices.get(item.productId)
          }));
          const { taxRate } = await taxRateProvider(transaction);
          const shippingQuote = input.channel === 'online' && input.fulfillment?.type === 'delivery'
            ? await shipping.quote({ postalCode: input.fulfillment.postalCode, items: input.items }, transaction)
            : null;
          if (input.channel === 'online' && shippingQuote &&
              (input.fulfillment.shippingZoneId !== shippingQuote.zoneId ||
               toCents(String(input.fulfillment.quotedShippingAmount)) !== toCents(shippingQuote.amount))) {
            throw new AppError(409, 'SHIPPING_QUOTE_CHANGED', 'Tarif berubah; hitung ulang ongkir sebelum checkout');
          }
          const effectiveSubtotalCents = calculationItems.reduce(
            (sum, item) => sum + toCents(String(item.salePrice)) * item.quantity, 0
          );
          let couponDiscountCents = 0;
          if (selectedCoupon) {
            const eligibleCents = calculationItems.reduce((sum, item) => {
              if (selectedCoupon.productId && selectedCoupon.productId !== item.productId) return sum;
              return sum + toCents(String(item.salePrice)) * item.quantity;
            }, 0);
            if (eligibleCents < toCents(String(selectedCoupon.minimumSubtotal))) {
              throw new AppError(409, 'COUPON_MINIMUM_NOT_MET', 'Cart does not meet the coupon minimum');
            }
            couponDiscountCents = selectedCoupon.promotionType === 'percent'
              ? Math.round(eligibleCents * percentageBasisPoints(String(selectedCoupon.value)) / 10000)
              : Math.min(eligibleCents, toCents(String(selectedCoupon.value)));
          }
          const loyaltyPolicy = input.loyaltyPoints ? await loyaltyPolicyProvider(transaction) : null;
          const pointDiscountCents = (input.loyaltyPoints ?? 0) *
            (loyaltyPolicy ? toCents(String(loyaltyPolicy.currencyPerPoint)) : 0);
          const bundleDiscountCents = selectedBundle ? promotionSelection.discountCents : 0;
          const requestedDiscount = input.discount?.type === 'percent'
            ? Math.round(effectiveSubtotalCents * percentageBasisPoints(String(input.discount.value)) / 10000)
            : toCents(String(input.discount?.value ?? '0'));
          if (requestedDiscount + couponDiscountCents + pointDiscountCents + bundleDiscountCents > effectiveSubtotalCents) {
            throw new AppError(409, 'DISCOUNT_EXCEEDS_SUBTOTAL', 'Discounts and loyalty redemption exceed the eligible subtotal');
          }
          const discountCents = requestedDiscount + couponDiscountCents + pointDiscountCents + bundleDiscountCents;
          const saleCalculation = {
            items: calculationItems,
            discount: { type: 'amount', value: fromCents(discountCents) },
            taxRate,
            tipAmount: input.tipAmount ?? '0',
            shippingAmount: shippingQuote?.amount ?? '0'
          };
          let giftCardAmountCents = 0;
          let storeCreditAmountCents = 0;
          let totals;
          if (input.paymentMethod === 'mixed') {
            const preview = calculateSale({ ...saleCalculation, amountPaid: '0', allowUnpaid: true });
            const splitPaidCents = input.paymentTenders.reduce((sum, tender) =>
              sum + toCents(String(tender.amount)), 0);
            if (splitPaidCents !== toCents(preview.total) ||
                toCents(String(input.amountPaid)) !== splitPaidCents) {
              throw new AppError(409, 'SPLIT_TENDER_TOTAL_MISMATCH', 'Jumlah pembayaran campuran harus sama persis dengan total transaksi');
            }
            totals = calculateSale({ ...saleCalculation, amountPaid: fromCents(splitPaidCents) });
          } else if (giftCard || input.paymentMethod === 'store_credit' ||
              input.storeCreditLimit !== undefined ||
              toCents(String(input.storeCreditAmount ?? '0')) > 0) {
            const preview = calculateSale({
              ...saleCalculation,
              amountPaid: '0',
              allowUnpaid: true
            });
            const totalCents = toCents(preview.total);
            giftCardAmountCents = giftCard
              ? Math.min(toCents(String(giftCard.balance)), totalCents)
              : 0;
            storeCreditAmountCents = input.storeCreditLimit !== undefined
              ? Math.min(
                  toCents(String(customer?.storeCreditBalance ?? '0')),
                  totalCents - giftCardAmountCents,
                  toCents(String(input.storeCreditLimit))
                )
              : input.paymentMethod === 'store_credit'
                ? totalCents
                : toCents(String(input.storeCreditAmount ?? '0'));
            if (input.paymentMethod === 'gift_card' && giftCardAmountCents < totalCents) {
              throw new AppError(409, 'GIFT_CARD_BALANCE_INSUFFICIENT', 'Saldo gift card tidak mencukupi untuk membayar seluruh transaksi');
            }
            if (storeCreditAmountCents > 0) {
              if (!customer) throw new AppError(400, 'STORE_CREDIT_CUSTOMER_REQUIRED', 'Pelanggan wajib dipilih untuk menggunakan store credit');
              if (storeCreditAmountCents > totalCents - giftCardAmountCents) {
                throw new AppError(409, 'STORE_CREDIT_AMOUNT_EXCEEDS_BALANCE_DUE', 'Store credit melebihi sisa tagihan transaksi');
              }
              if (storeCreditAmountCents > toCents(String(customer.storeCreditBalance ?? '0'))) {
                throw new AppError(409, 'INSUFFICIENT_STORE_CREDIT', 'Saldo store credit pelanggan tidak mencukupi');
              }
            }
            const externalTenderCents = ['gift_card', 'store_credit'].includes(input.paymentMethod)
              ? 0
              : toCents(String(input.amountPaid));
            if (giftCardAmountCents + storeCreditAmountCents + externalTenderCents < totalCents) {
              throw new AppError(409, 'PAYMENT_AMOUNT_TOO_LOW', 'Saldo gift card, store credit, dan pembayaran lain belum mencukupi');
            }
            totals = calculateSale({
              ...saleCalculation,
              amountPaid: fromCents(giftCardAmountCents + storeCreditAmountCents + externalTenderCents)
            });
          } else {
            totals = calculateSale({
              ...saleCalculation,
              amountPaid: input.channel === 'online' ? '0' : input.amountPaid,
              allowUnpaid: input.channel === 'online' || input.paymentMethod === 'on_account'
            });
          }
          if (input.paymentMethod === 'on_account') {
            if (!customer) {
              throw new AppError(400, 'CUSTOMER_REQUIRED_FOR_CREDIT', 'Pelanggan wajib dipilih untuk transaksi tempo');
            }
            await assertCustomerCreditAvailable(customer, totals.total, transaction, {
              requireConfiguredLimit: true
            });
          }
          if (['qris', 'edc'].includes(input.paymentMethod) && totals.changeDue !== '0.00') {
            throw new AppError(400, 'EXACT_PAYMENT_AMOUNT_REQUIRED', 'Pembayaran QRIS dan EDC harus sama dengan total transaksi');
          }
          const grossSubtotalCents = input.items.reduce((sum, item) =>
            sum + toCents(String(basePrices.get(item.productId))) * item.quantity, 0);
          const offerSavingsCents = grossSubtotalCents - effectiveSubtotalCents;
          totals.subtotal = fromCents(grossSubtotalCents);
          totals.discountAmount = fromCents(toCents(totals.discountAmount) + offerSavingsCents);

          const transactionLimitUser = await models.User?.findByPk(userId, {
            attributes: ['maxTransactionAmount'], transaction
          });
          const transactionLimit = transactionLimitUser?.maxTransactionAmount;
          if (transactionLimit !== null && transactionLimit !== undefined &&
              toCents(totals.total) > toCents(transactionLimit)) {
            throw new AppError(403, 'POS_TRANSACTION_LIMIT_EXCEEDED',
              `Total transaksi melampaui batas pengguna ${fromCents(toCents(transactionLimit))}. Minta admin mengubah batas sebelum checkout.`);
          }

          const saleId = randomUUID();
          const inventoryResult = await inventory.reservePosSale({
            saleId,
            items: input.items,
            actorId: userId,
            actorRole: requester?.role,
            warehouseId: input.warehouseId
          }, transaction);
          await inventoryAlerts.notifyPosSaleLowStock({
            saleId,
            items: input.items,
            productsById: productById,
            warehouseId: inventoryResult.warehouseId,
            locationId: inventoryResult.locationId,
            transaction
          });

          const records = saleCreateMapper({
            input: {
              ...input,
              shippingQuote,
              taxRate,
              cashierShiftId: cashierShift?.id,
              promotionId: selectedCoupon?.id ?? selectedBundle?.id ??
                (selectedOffers.length === 1 ? selectedOffers[0].id : null),
              giftCardId: giftCard?.id ?? null,
              giftCardAmount: fromCents(giftCardAmountCents),
              storeCreditAmount: fromCents(storeCreditAmountCents),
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
          if (customer?.userId) {
            await userNotificationModel.create({
              userId: customer.userId,
              category: 'order',
              title: 'Pesanan diterima',
              body: `Pesanan ${sale.id} diterima dan menunggu konfirmasi pembayaran.`,
              data: { saleId: sale.id, status: sale.status }
            }, { transaction });
          }
          if (input.loyaltyPoints) {
            await loyaltyPoints.redeem({
              customer,
              saleId,
              points: input.loyaltyPoints,
              transaction
            });
          }
          if (selectedCoupon) await selectedCoupon.increment('redemptionCount', { by: 1, transaction });
          if (selectedBundle) await selectedBundle.increment('redemptionCount', { by: 1, transaction });
          for (const offer of new Set(appliedPromotions.values())) {
            await offer.increment('redemptionCount', { by: 1, transaction });
          }
          if (giftCardAmountCents > 0) {
            const balanceAfter = toCents(String(giftCard.balance)) - giftCardAmountCents;
            await giftCard.update({
              balance: fromCents(balanceAfter),
              status: balanceAfter === 0 ? 'depleted' : 'active'
            }, { transaction });
            await models.PosGiftCardTransaction.create({
              id: randomUUID(),
              giftCardId: giftCard.id,
              transactionType: 'redeem',
              amount: fromCents(giftCardAmountCents),
              balanceAfter: fromCents(balanceAfter),
              saleId,
              createdBy: userId
            }, { transaction });
          }
          if (storeCreditAmountCents > 0) {
            const balanceAfter = toCents(String(customer.storeCreditBalance)) - storeCreditAmountCents;
            await customer.update({ storeCreditBalance: fromCents(balanceAfter) }, { transaction });
            await models.CustomerStoreCreditTransaction.create({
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
          return sale;
        };
        return await (parentTransaction
          ? execute(parentTransaction)
          : sequelizeClient.transaction(execute));
      } catch (error) {
        if (!parentTransaction && error.posBlockedCheckoutItems?.length) {
          try {
            const attemptId = randomUUID();
            await merchandising.recordBlockedCheckoutAttempts(error.posBlockedCheckoutItems.map((item) => ({
              attemptId,
              branchId: item.branchId,
              productId: item.productId,
              attemptedBy: userId,
              quantity: item.quantity,
              channel: input.channel ?? 'in_store',
              reason: item.reason
            })));
          } catch (recordError) {
            logger.error({ err: recordError }, 'Failed to record blocked POS checkout attempt');
          }
        }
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
    },

    async listMySales(userId, query) {
      return saleRepository.findMine(userId, query);
    },

    async searchSales(query, branchIds = null) {
      return saleRepository.searchTransactions({ ...query, branchIds });
    }
  };
}

const defaultSaleService = createSaleService();
export const createSale = (...args) => defaultSaleService.createSale(...args);
export async function createSplitBill({ input, userId, requester, idempotencyKey }) {
  if (!idempotencyKey) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Split bill requires an idempotency key');
  if (input.bills.length < 2 || input.bills.length > 8) throw new AppError(400, 'INVALID_SPLIT_BILL', 'Split bill must contain 2 to 8 bills');
  if (input.bills.some((bill) => bill.paymentTenders?.length && bill.paymentMethod !== 'mixed')) {
    throw new AppError(400, 'INVALID_SPLIT_BILL', 'Tender breakdown is only valid for mixed payment');
  }

  return sequelize.transaction(async (transaction) => {
    const splitKey = (index) => createHash('sha256').update(`${idempotencyKey}:bill:${index + 1}`).digest('hex');
    const firstKey = splitKey(0);
    const priorFirstSale = await sales.findByIdempotencyKey(firstKey);
    const splitBillGroupId = priorFirstSale?.splitBillGroupId ?? randomUUID();
    const createdSales = [];
    for (const [index, bill] of input.bills.entries()) {
      const saleInput = {
        warehouseId: input.warehouseId,
        cashierShiftId: input.cashierShiftId,
        taxRate: input.taxRate,
        channel: 'in_store',
        applyOffers: false,
        discount: { type: 'amount', value: '0' },
        customerId: bill.customerId,
        items: bill.items,
        paymentMethod: bill.paymentMethod,
        amountPaid: bill.amountPaid,
        ...(bill.paymentTenders ? { paymentTenders: bill.paymentTenders } : {}),
        splitBillGroupId,
        splitBillLabel: bill.label
      };
      const sale = await defaultSaleService.createSale({
        input: saleInput,
        userId,
        requester,
        idempotencyKey: splitKey(index),
        transaction
      });
      createdSales.push(sale);
    }
    return { splitBillGroupId, sales: createdSales };
  });
}
export const getSale = (...args) => defaultSaleService.getSale(...args);
export const listMySales = (...args) => defaultSaleService.listMySales(...args);
export const searchSales = (...args) => defaultSaleService.searchSales(...args);
