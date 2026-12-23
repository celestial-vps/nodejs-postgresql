import { PosPriceRulesDataRepository } from '../repositories/pos-price-rules-data-repository.js';
const dataRepository = new PosPriceRulesDataRepository();

const businessDateInJakarta = (date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(date);

export async function resolveCurrentPriceRules({
  productIds,
  channel,
  customerId,
  warehouseId,
  transaction,
  model = PosPriceRulesDataRepository.models.PosPriceRule,
  now = new Date()
}) {
  if (!productIds.length) return new Map();
  const businessDate = businessDateInJakarta(now);
  const rules = await dataRepository.resolveCurrentPriceRulesPosPriceRuleFindAll(model, productIds, customerId, channel, businessDate, warehouseId, transaction);
  const resolved = new Map();
  for (const rule of rules) {
    const current = resolved.get(rule.productId);
    const ruleSpecificity = Number(Boolean(rule.customerId)) * 2 + Number(Boolean(rule.warehouseId));
    const currentSpecificity = current
      ? Number(Boolean(current.customerId)) * 2 + Number(Boolean(current.warehouseId))
      : -1;
    if (!current || ruleSpecificity > currentSpecificity ||
        (ruleSpecificity === currentSpecificity && rule.effectiveFrom > current.effectiveFrom)) {
      resolved.set(rule.productId, rule);
    }
  }
  return resolved;
}
