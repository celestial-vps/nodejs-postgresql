import { Op } from 'sequelize';
import { PosPriceRule } from '../config/models.js';

const businessDateInJakarta = (date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(date);

export async function resolveCurrentPriceRules({
  productIds,
  channel,
  customerId,
  warehouseId,
  transaction,
  model = PosPriceRule,
  now = new Date()
}) {
  if (!productIds.length) return new Map();
  const businessDate = businessDateInJakarta(now);
  const rules = await model.findAll({
    where: {
      productId: { [Op.in]: productIds },
      [Op.or]: [
        { customerId: null },
        ...(customerId ? [{ customerId }] : [])
      ],
      channel,
      active: true,
      effectiveFrom: { [Op.lte]: businessDate },
      [Op.and]: [
        { [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: businessDate } }] },
        {
          [Op.or]: [
            { warehouseId: null },
            ...(warehouseId ? [{ warehouseId }] : [])
          ]
        }
      ]
    },
    ...(transaction ? {
      transaction,
      lock: transaction.LOCK.SHARE
    } : {}),
    order: [['effectiveFrom', 'DESC']]
  });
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
