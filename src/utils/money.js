export function toCents(value) {
  const [whole, fraction = '', ...extra] = String(value).split('.');
  if (extra.length || !/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) {
    throw new TypeError('Money value must have at most two decimal places');
  }
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new RangeError('Money value exceeds supported range');
  return cents;
}

export function fromCents(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

export function percentageBasisPoints(value) {
  const [whole, fraction = '', ...extra] = String(value).split('.');
  if (extra.length || !/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) {
    throw new TypeError('Percentage must be a non-negative value with at most two decimal places');
  }
  const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(basisPoints)) throw new RangeError('Percentage exceeds supported range');
  return basisPoints;
}

export function calculateSale({ items, discount, taxRate, tipAmount = '0', shippingAmount = '0', amountPaid, allowUnpaid = false }) {
  if (!Array.isArray(items) || items.length === 0) throw new TypeError('At least one item is required');
  // 999,999,999,999.99: matches the request schema limit; sale columns are numeric(19,2) and
  // the cents value stays well inside Number.MAX_SAFE_INTEGER.
  const maximumCents = 99_999_999_999_999;
  const subtotalCents = items.reduce((sum, item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) throw new TypeError('Invalid item quantity');
    const total = sum + toCents(item.salePrice) * item.quantity;
    if (!Number.isSafeInteger(total) || total > maximumCents) throw new RangeError('Subtotal exceeds supported range');
    return total;
  }, 0);
  if (!['percent', 'amount'].includes(discount.type)) throw new TypeError('Invalid discount type');
  const discountRate = discount.type === 'percent' ? percentageBasisPoints(discount.value) : null;
  if (discountRate !== null && discountRate > 10000) throw new RangeError('Discount percentage cannot exceed 100');
  const discountCents = discount.type === 'percent'
    ? Math.round(subtotalCents * discountRate / 10000)
    : toCents(discount.value);
  if (discountCents > subtotalCents) throw new RangeError('Discount cannot exceed subtotal');
  const taxableCents = subtotalCents - discountCents;
  const taxRateBasisPoints = percentageBasisPoints(taxRate);
  if (taxRateBasisPoints > 10000) throw new RangeError('Tax rate cannot exceed 100');
  const taxCents = Math.round(taxableCents * taxRateBasisPoints / 10000);
  const tipCents = toCents(tipAmount);
  const shippingCents = toCents(shippingAmount);
  const totalCents = taxableCents + taxCents + tipCents + shippingCents;
  if (totalCents > maximumCents) throw new RangeError('Total exceeds supported range');
  const paidCents = allowUnpaid ? 0 : toCents(amountPaid);
  if (!allowUnpaid && paidCents < totalCents) throw new RangeError('Amount paid is less than total');
  return {
    subtotal: fromCents(subtotalCents),
    discountAmount: fromCents(discountCents),
    taxAmount: fromCents(taxCents),
    tipAmount: fromCents(tipCents),
    shippingAmount: fromCents(shippingCents),
    total: fromCents(totalCents),
    amountPaid: fromCents(paidCents),
    changeDue: fromCents(Math.max(0, paidCents - totalCents))
  };
}
