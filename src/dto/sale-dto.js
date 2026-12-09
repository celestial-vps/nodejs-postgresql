export function saleDto(sale) {
  return {
    id: sale.id,
    customerId: sale.customerId ?? null,
    status: sale.status,
    paymentUrl: sale.paymentUrl ?? null,
    paymentReference: sale.paymentReference ?? null,
    failureReason: sale.failureReason ?? null,
    channel: sale.channel ?? 'in_store',
    fulfillmentType: sale.fulfillmentType ?? 'counter',
    fulfillmentDetails: sale.fulfillmentDetails ?? null,
    subtotal: sale.subtotal,
    discountType: sale.discountType,
    discountValue: sale.discountValue,
    discountAmount: sale.discountAmount,
    taxRate: sale.taxRate,
    taxAmount: sale.taxAmount,
    total: sale.total,
    amountPaid: sale.amountPaid,
    changeDue: sale.changeDue,
    giftCardAmount: sale.giftCardAmount ?? '0.00',
    storeCreditAmount: sale.storeCreditAmount ?? '0.00',
    paymentMethod: sale.paymentMethod ?? 'cash',
    failureReason: sale.failureReason,
    items: sale.items?.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.productName,
      sku: item.sku,
      warrantyDays: item.warrantyDays ?? 0,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal
    })) ?? [],
    createdAt: sale.createdAt,
    updatedAt: sale.updatedAt
  };
}
