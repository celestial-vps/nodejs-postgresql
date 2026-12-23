import { AppError } from '../utils/errors.js';
import { loyaltyPointsService } from './loyalty-points-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { LoyaltyRewardDataRepository } from '../repositories/loyalty-reward-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new LoyaltyRewardDataRepository();

const plain = (value) => value?.get ? value.get({ plain: true }) : value;

export function createLoyaltyRewardService({
  database,
  customerModel = LoyaltyRewardDataRepository.models.Customer,
  rewardModel = LoyaltyRewardDataRepository.models.LoyaltyReward,
  redemptionModel = LoyaltyRewardDataRepository.models.LoyaltyRewardRedemption,
  pointsService = loyaltyPointsService,
  clock = () => new Date()
} = {}) {
  async function findCustomer(userId, transaction) {
    const customer = await dataRepository.findCustomerCustomerFindOne(customerModel, userId, transaction);
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async listRewards({ page = 1, limit = 20, availableOnly = true } = {}) {
      const now = clock();
      const whereClause = dataRepository.listRewardsCondition(availableOnly, now);
      const result = await dataRepository.listRewardsLoyaltyRewardFindAndCountAll(rewardModel, whereClause, limit, page);
      return {
        data: result.rows.map(plain),
        pagination: { page, limit, total: result.count }
      };
    },

    async createReward(input, actorId) {
      if (input.expiresAt && new Date(input.expiresAt) <= new Date(input.startsAt)) {
        throw new AppError(400, 'INVALID_REWARD_WINDOW', 'Masa berlaku reward harus setelah tanggal mulai');
      }
      return plain(await dataRepository.createRewardLoyaltyRewardCreate(rewardModel, input, actorId));
    },

    async updateReward(id, input) {
      return new TransactionManager(database).run(async (transaction) => {
        const reward = await dataRepository.updateRewardLoyaltyRewardFindByPk(rewardModel, id, transaction);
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
        await records.update(reward, nextValues, { transaction });
        return plain(reward);
      });
    },

    async redeem({ userId, rewardId, idempotencyKey }) {
      return new TransactionManager(database).run(async (transaction) => {
        const customer = await findCustomer(userId, transaction);
        const existing = await dataRepository.redeemLoyaltyRewardRedemptionFindOne(redemptionModel, customer, idempotencyKey, transaction);
        if (existing) {
          if (existing.rewardId !== rewardId) {
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah digunakan untuk reward lain');
          }
          return plain(existing);
        }

        const reward = await dataRepository.redeemLoyaltyRewardFindByPk2(rewardModel, rewardId, transaction);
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
        const redemption = await dataRepository.redeemLoyaltyRewardRedemptionCreate(redemptionModel, reward, customer, ledgerEntry, idempotencyKey, transaction);
        await records.update(reward, { redemptionCount: Number(reward.redemptionCount) + 1 }, { transaction });
        return plain(redemption);
      });
    },

    async listMyRedemptions(userId, { page = 1, limit = 20 } = {}) {
      const customer = await findCustomer(userId);
      const result = await dataRepository.listMyRedemptionsLoyaltyRewardRedemptionFindAndCountAll(redemptionModel, customer, rewardModel, limit, page);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listRedemptions({ page = 1, limit = 20, status } = {}) {
      const result = await dataRepository.listRedemptionsLoyaltyRewardRedemptionFindAndCountAll(redemptionModel, status, rewardModel, limit, page);
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async fulfillRedemption(id, actorId) {
      return new TransactionManager(database).run(async (transaction) => {
        const redemption = await dataRepository.fulfillRedemptionLoyaltyRewardRedemptionFindByPk(redemptionModel, id, transaction);
        if (!redemption) throw new AppError(404, 'LOYALTY_REDEMPTION_NOT_FOUND', 'Penukaran reward tidak ditemukan');
        if (redemption.status === 'fulfilled') return plain(redemption);
        await records.update(redemption, {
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
