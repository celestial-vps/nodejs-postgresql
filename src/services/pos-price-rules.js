import { Op } from 'sequelize';
import { PosPriceRule } from '../config/models.js';

const businessDateInJakarta = (date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(date);

export async function resolveCurrentPriceRules({
  productIds,
  channel,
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
    if (!current || (rule.warehouseId && !current.warehouseId)) resolved.set(rule.productId, rule);
  }
  return resolved;
}
