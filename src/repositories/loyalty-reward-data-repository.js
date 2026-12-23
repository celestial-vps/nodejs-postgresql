import { Op, where, col } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { Customer, LoyaltyReward, LoyaltyRewardRedemption } from '../config/models.js';
/**
 * Sequelize model code of loyalty-reward-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class LoyaltyRewardDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Customer, LoyaltyReward, LoyaltyRewardRedemption };
  findCustomerCustomerFindOne(customerModel, userId, transaction) {
    return customerModel.findOne({
      where: { userId, active: true },
      ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {})
    });
  }
  listRewardsCondition(availableOnly, now) {
    return availableOnly
        ? {
            active: true,
            startsAt: { [Op.lte]: now },
            [Op.and]: [
              { [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] },
              where(col('redemption_count'), Op.lt, col('quota'))
            ]
          }
        : {};
  }
  listRewardsLoyaltyRewardFindAndCountAll(rewardModel, whereClause, limit, page) {
    return rewardModel.findAndCountAll({
        where: whereClause,
        order: [['startsAt', 'DESC'], ['createdAt', 'DESC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  createRewardLoyaltyRewardCreate(rewardModel, input, actorId) {
    return rewardModel.create({
        id: randomUUID(),
        ...input,
        description: input.description || null,
        active: true,
        redemptionCount: 0,
        createdBy: actorId
      });
  }
  updateRewardLoyaltyRewardFindByPk(rewardModel, id, transaction) {
    return rewardModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  redeemLoyaltyRewardRedemptionFindOne(redemptionModel, customer, idempotencyKey, transaction) {
    return redemptionModel.findOne({
          where: { customerId: customer.id, idempotencyKey },
          transaction
        });
  }
  redeemLoyaltyRewardFindByPk2(rewardModel, rewardId, transaction) {
    return rewardModel.findByPk(rewardId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  redeemLoyaltyRewardRedemptionCreate(redemptionModel, reward, customer, ledgerEntry, idempotencyKey, transaction) {
    return redemptionModel.create({
          id: randomUUID(),
          rewardId: reward.id,
          customerId: customer.id,
          loyaltyTransactionId: ledgerEntry.id,
          idempotencyKey,
          status: 'pending'
        }, { transaction });
  }
  listMyRedemptionsLoyaltyRewardRedemptionFindAndCountAll(redemptionModel, customer, rewardModel, limit, page) {
    return redemptionModel.findAndCountAll({
        where: { customerId: customer.id },
        include: [{ model: rewardModel, as: 'reward' }],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  listRedemptionsLoyaltyRewardRedemptionFindAndCountAll(redemptionModel, status, rewardModel, limit, page) {
    return redemptionModel.findAndCountAll({
        where: status ? { status } : {},
        include: [
          { model: rewardModel, as: 'reward' },
          { model: Customer, as: 'customer', attributes: ['id', 'name', 'email'] }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  fulfillRedemptionLoyaltyRewardRedemptionFindByPk(redemptionModel, id, transaction) {
    return redemptionModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
}
