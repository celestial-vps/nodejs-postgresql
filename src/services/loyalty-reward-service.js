import { randomUUID } from 'node:crypto';
import { Op, col, where } from 'sequelize';
import {
  Customer,
  LoyaltyReward,
  LoyaltyRewardRedemption
} from '../config/models.js';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { loyaltyPointsService } from './loyalty-points-service.js';

const plain = (value) => value?.get ? value.get({ plain: true }) : value;

export function createLoyaltyRewardService({
  database = sequelize,
  customerModel = Customer,
  rewardModel = LoyaltyReward,
  redemptionModel = LoyaltyRewardRedemption,
  pointsService = loyaltyPointsService,
  clock = () => new Date()
} = {}) {
  async function findCustomer(userId, transaction) {
    const customer = await customerModel.findOne({
      where: { userId, active: true },
      ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {})
    });
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async listRewards({ page = 1, limit = 20, availableOnly = true } = {}) {
      const now = clock();
      const whereClause = availableOnly
        ? {
            active: true,
            startsAt: { [Op.lte]: now },
            [Op.and]: [
              { [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] },
              where(col('redemption_count'), Op.lt, col('quota'))
            ]
          }
        : {};
      const result = await rewardModel.findAndCountAll({
        where: whereClause,
        order: [['startsAt', 'DESC'], ['createdAt', 'DESC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit
      });
      return {
        data: result.rows.map(plain),
        pagination: { page, limit, total: result.count }
      };
    },

    async createReward(input, actorId) {
      if (input.expiresAt && new Date(input.expiresAt) <= new Date(input.startsAt)) {
        throw new AppError(400, 'INVALID_REWARD_WINDOW', 'Masa berlaku reward harus setelah tanggal mulai');
      }
      return plain(await rewardModel.create({
        id: randomUUID(),
        ...input,
        description: input.description || null,
        active: true,
        redemptionCount: 0,
        createdBy: actorId
      }));
    },

    async updateReward(id, input) {
      return database.transaction(async (transaction) => {
        const reward = await rewardModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!reward) throw new AppError(404, 'LOYALTY_REWARD_NOT_FOUND', 'Reward tidak ditemukan');
        const nextValues = { ...input };
        const nextStart = nextValues.startsAt ?? reward.startsAt;
        const nextExpiry = nextValues.expiresAt === undefined ? reward.expiresAt : nextValues.expiresAt;
        if (nextExpiry && new Date(nextExpiry) <= new Date(nextStart)) {
          throw new AppError(400, 'INVALID_REWARD_WINDOW', 'Masa berlaku reward harus setelah tanggal mulai');
        }
        if (nextValues.quota !== undefined && nextValues.quota < Number(reward.redemptionCount)) {
          throw new AppError(409, 'REWARD_QUOTA_BELOW_REDEMPTIONS', 'Kuota tidak boleh lebih kecil dari jumlah reward yang sudah ditukar');
        }
        await reward.update(nextValues, { transaction });
        return plain(reward);
      });
    },

    async redeem({ userId, rewardId, idempotencyKey }) {
      return database.transaction(async (transaction) => {
        const customer = await findCustomer(userId, transaction);
        const existing = await redemptionModel.findOne({
          where: { customerId: customer.id, idempotencyKey },
          transaction
        });
        if (existing) {
          if (existing.rewardId !== rewardId) {
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah digunakan untuk reward lain');
          }
          return plain(existing);
        }

        const reward = await rewardModel.findByPk(rewardId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const now = clock();
        if (!reward || !reward.active || new Date(reward.startsAt) > now ||
            (reward.expiresAt && new Date(reward.expiresAt) <= now)) {
          throw new AppError(404, 'LOYALTY_REWARD_UNAVAILABLE', 'Reward tidak tersedia');
        }
        if (Number(reward.redemptionCount) >= Number(reward.quota)) {
          throw new AppError(409, 'LOYALTY_REWARD_SOLD_OUT', 'Kuota reward sudah habis');
        }

        const ledgerEntry = await pointsService.redeem({
          customer,
          points: Number(reward.pointsCost),
          saleId: null,
          transaction,
          description: `Redeemed loyalty reward ${reward.id}: ${reward.name}`
        });
        const redemption = await redemptionModel.create({
          id: randomUUID(),
          rewardId: reward.id,
          customerId: customer.id,
          loyaltyTransactionId: ledgerEntry.id,
          idempotencyKey,
          status: 'pending'
        }, { transaction });
        await reward.update({ redemptionCount: Number(reward.redemptionCount) + 1 }, { transaction });
        return plain(redemption);
      });
    },

    async listMyRedemptions(userId, { page = 1, limit = 20 } = {}) {
      const customer = await findCustomer(userId);
      const result = await redemptionModel.findAndCountAll({
        where: { customerId: customer.id },
        include: [{ model: rewardModel, as: 'reward' }],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listRedemptions({ page = 1, limit = 20, status } = {}) {
      const result = await redemptionModel.findAndCountAll({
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
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async fulfillRedemption(id, actorId) {
      return database.transaction(async (transaction) => {
        const redemption = await redemptionModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!redemption) throw new AppError(404, 'LOYALTY_REDEMPTION_NOT_FOUND', 'Penukaran reward tidak ditemukan');
        if (redemption.status === 'fulfilled') return plain(redemption);
        await redemption.update({
          status: 'fulfilled',
          fulfilledBy: actorId,
          fulfilledAt: clock()
        }, { transaction });
        return plain(redemption);
      });
    }
  };
}

export const loyaltyRewardService = createLoyaltyRewardService();
