import { fromCents, toCents } from '../utils/money.js';

export function saleCreateMapper({ input, userId, idempotencyKey, requestHash, totals }) {
  return {
    sale: {
      idempotencyKey: idempotencyKey ?? null,
      requestHash: idempotencyKey ? requestHash : null,
      userId,
      customerId: input.customerId ?? null,
      cashierShiftId: input.cashierShiftId ?? null,
      channel: input.channel ?? 'in_store',
      giftReceipt: input.giftReceipt ?? false,
      businessInvoice: input.businessInvoice ?? null,
      fulfillmentType: input.fulfillment?.type ?? 'counter',
      fulfillmentDetails: input.fulfillment?.type && input.fulfillment.type !== 'counter'
        ? {
            recipientName: input.fulfillment.recipientName ?? null,
            deliveryAddress: input.fulfillment.address ?? null,
            postalCode: input.fulfillment.postalCode ?? null,
            shippingZoneName: input.shippingQuote?.zoneName ?? null,
            shippingEtaMinDays: input.shippingQuote?.etaMinDays ?? null,
            shippingEtaMaxDays: input.shippingQuote?.etaMaxDays ?? null,
            pickupLocation: input.fulfillment.pickupLocation ?? null,
            pickupWindowStart: input.fulfillment.pickupWindowStart ?? null,
            pickupWindowEnd: input.fulfillment.pickupWindowEnd ?? null,
            notes: input.fulfillment.notes ?? null
          }
        : null,
      promotionId: input.promotionId ?? null,
      couponCode: input.couponCode ?? null,
      giftCardId: input.giftCardId ?? null,
      giftCardAmount: input.giftCardAmount ?? '0.00',
      storeCreditAmount: input.storeCreditAmount ?? '0.00',
      loyaltyPointsRedeemed: input.loyaltyPoints ?? 0,
      ...totals,
      discountType: input.discount.type,
      discountValue: input.discount.value,
      taxRate: input.taxRate,
      shippingAmount: totals.shippingAmount ?? '0.00',
      paymentMethod: input.paymentMethod ?? 'cash',
      paymentBreakdown: input.paymentTenders ?? [],
      splitBillGroupId: input.splitBillGroupId ?? null,
      splitBillLabel: input.splitBillLabel ?? null,
      customerEmail: input.customerEmail ?? null,
      customerPhone: input.customerPhone ?? null,
      customerWhatsappOptIn: input.whatsappOptIn ?? false,
      status: 'waiting'
    },
    event: { amount: totals.total, currency: 'IDR' }
  };
}

export function saleItemCreateMapper(
  items,
  productsById,
  costByItemId = new Map(),
  effectivePrices = new Map(),
  appliedPromotions = new Map(),
  appliedPriceRules = new Map()
) {
  return items.map((item) => {
    const product = productsById.get(item.productId);
    const unitPrice = effectivePrices.get(item.productId) ?? product.salePrice;
    return {
      productId: product.id,
      promotionId: appliedPromotions.get(item.productId)?.id ?? null,
      priceRuleId: appliedPriceRules.get(item.productId)?.id ?? null,
      productName: product.name,
      sku: product.sku,
      warrantyDays: product.warrantyDays ?? 0,
      unitPrice,
      costPrice: costByItemId.get(item.productId) ?? product.costPrice,
      quantity: item.quantity,
      itemNote: item.note ?? null,
      lineTotal: fromCents(toCents(unitPrice) * item.quantity)
    };
  });
}

export function saleReceiptMapper(sale) {
  const giftReceipt = Boolean(sale.giftReceipt);
  return {
    recipient: sale.customerEmail,
    payload: {
      saleId: sale.id,
      giftReceipt,
      paymentStatus: sale.status,
      failureReason: sale.failureReason,
      createdAt: sale.createdAt,
      ...(giftReceipt ? {} : {
        subtotal: sale.subtotal,
        discountAmount: sale.discountAmount,
        taxAmount: sale.taxAmount,
        tipAmount: sale.tipAmount ?? '0.00',
        shippingAmount: sale.shippingAmount ?? '0.00',
        total: sale.total,
        amountPaid: sale.amountPaid,
        changeDue: sale.changeDue,
        giftCardAmount: sale.giftCardAmount ?? '0.00',
        storeCreditAmount: sale.storeCreditAmount ?? '0.00',
        businessInvoice: sale.businessInvoice ?? null
      }),
      items: sale.items.map((item) => ({
        name: item.productName,
        sku: item.sku,
        warrantyDays: item.warrantyDays ?? 0,
        quantity: item.quantity,
        note: item.itemNote ?? null,
        ...(giftReceipt ? {} : { unitPrice: item.unitPrice, lineTotal: item.lineTotal })
      }))
    }
  };
}
