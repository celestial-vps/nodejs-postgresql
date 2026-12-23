// Exact decimal arithmetic on strings/numbers with a known number of fraction digits, using BigInt.
const toScaled = (value, scale) => {
  const text = typeof value === 'number' ? value.toFixed(scale) : String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new TypeError(`Invalid decimal: ${value}`);
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > scale) throw new RangeError(`Decimal ${value} has more than ${scale} fraction digits`);
  const scaled = BigInt(whole + fraction.padEnd(scale, '0'));
  return sign ? -scaled : scaled;
};
const format = (scaled, scale) => {
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale);
  return `${negative ? '-' : ''}${whole}${scale ? `.${fraction}` : ''}`;
};
const roundScaled = (value, fromScale, scale) => {
  const drop = fromScale - scale;
  if (drop <= 0) return format(value * 10n ** BigInt(-drop), scale);
  const divisor = 10n ** BigInt(drop);
  const magnitude = value < 0n ? -value : value;
  const rounded = (magnitude + divisor / 2n) / divisor;
  return format(value < 0n ? -rounded : rounded, scale);
};
/**
 * Σ a × b over `pairs`, rounded half away from zero to `scale` digits like PostgreSQL round(numeric, scale)
 * and numeric(p, scale) casts. `aScale` and `bScale` are the maximum fraction digits of the inputs.
 */
export function sumOfProducts(pairs, aScale, bScale, scale) {
  const total = pairs.reduce((sum, [a, b]) => sum + toScaled(a, aScale) * toScaled(b, bScale), 0n);
  return roundScaled(total, aScale + bScale, scale);
}
/** a × b rounded like {@link sumOfProducts}. */
export function multiplyDecimal(a, aScale, b, bScale, scale) {
  return sumOfProducts([[a, b]], aScale, bScale, scale);
}