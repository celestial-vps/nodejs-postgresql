import { Op } from 'sequelize';
import { PosPriceRule } from '../config/models.js';
/**
 * Sequelize model code of pos-price-rules.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PosPriceRulesDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { PosPriceRule };
  resolveCurrentPriceRulesPosPriceRuleFindAll(model, productIds, customerId, channel, businessDate, warehouseId, transaction) {
    return model.findAll({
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
  }
}
