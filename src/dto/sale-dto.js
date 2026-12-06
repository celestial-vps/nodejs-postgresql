export function saleDto(sale) {
  return {
    id: sale.id,
    customerId: sale.customerId ?? null,
    status: sale.status,
    paymentUrl: sale.paymentUrl ?? null,
    subtotal: sale.subtotal,
    discountType: sale.discountType,
    discountValue: sale.discountValue,
    discountAmount: sale.discountAmount,
    taxRate: sale.taxRate,
    taxAmount: sale.taxAmount,
    total: sale.total,
    amountPaid: sale.amountPaid,
    changeDue: sale.changeDue,
    paymentMethod: sale.paymentMethod ?? 'cash',
    failureReason: sale.failureReason,
    items: sale.items?.map((item) => ({
      productId: item.productId,
      name: item.productName,
      sku: item.sku,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal
    })) ?? [],
    createdAt: sale.createdAt,
    updatedAt: sale.updatedAt
  };
}
