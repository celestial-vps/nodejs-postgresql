import { AppError } from '../utils/errors.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { LoyaltyPointsDataRepository } from '../repositories/loyalty-points-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new LoyaltyPointsDataRepository();

function addMonths(date, months) {
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function createLoyaltyPointsService({
  customerModel = LoyaltyPointsDataRepository.models.Customer,
  loyaltyTransactionModel = LoyaltyPointsDataRepository.models.LoyaltyTransaction,
  lotModel = LoyaltyPointsDataRepository.models.LoyaltyPointLot,
  allocationModel = LoyaltyPointsDataRepository.models.LoyaltyPointRedemptionAllocation,
  database,
  policyProvider = getPosBusinessPolicy,
  clock = () => new Date()
} = {}) {
  function tierFor(points, policy) {
    return points >= policy.platinumTierPoints ? 'platinum'
      : points >= policy.goldTierPoints ? 'gold'
        : points >= policy.silverTierPoints ? 'silver'
          : 'standard';
  }

  async function ensureLegacyLot(customer, transaction) {
    const existing = await dataRepository.ensureLegacyLotLoyaltyPointLotFindOne(lotModel, customer, transaction);
    if (!existing && Number(customer.loyaltyPoints) > 0) {
      await dataRepository.ensureLegacyLotLoyaltyPointLotCreate(lotModel, customer, transaction);
    }
  }

  async function expireCustomer(customer, transaction, now = clock()) {
    await ensureLegacyLot(customer, transaction);
    const expiredLots = await dataRepository.expireCustomerLoyaltyPointLotFindAll(lotModel, customer, now, transaction);
    const expiredPoints = expiredLots.reduce((total, lot) => total + Number(lot.remainingPoints), 0);
    if (!expiredPoints) return 0;

    for (const lot of expiredLots) {
      const points = Number(lot.remainingPoints);
      await records.update(lot, { remainingPoints: 0 }, { transaction });
      await dataRepository.expireCustomerLoyaltyTransactionCreate(loyaltyTransactionModel, customer, points, lot, transaction);
    }
    const updatedBalance = Math.max(0, Number(customer.loyaltyPoints) - expiredPoints);
    const policy = await policyProvider(transaction);
    await records.update(customer, {
      loyaltyPoints: updatedBalance,
      membershipTier: tierFor(updatedBalance, policy)
    }, { transaction });
    return expiredPoints;
  }

  return {
    expireCustomer,

    async expirePoints() {
      const dueLots = await dataRepository.expirePointsLoyaltyPointLotFindAll(lotModel, clock);
      let expiredPoints = 0;
      for (const row of dueLots) {
        const expired = await new TransactionManager(database).run(async (transaction) => {
          const customer = await dataRepository.expirePointsCustomerFindByPk(customerModel, row, transaction);
          if (!customer) return 0;
          return expireCustomer(customer, transaction);
        });
        expiredPoints += expired;
      }
      return { customers: dueLots.length, expiredPoints };
    },

    async redeem({ customer, saleId = null, points, transaction, description }) {
      await expireCustomer(customer, transaction);
      const lots = await dataRepository.redeemLoyaltyPointLotFindAll(lotModel, customer, transaction);
      const available = lots.reduce((total, lot) => total + Number(lot.remainingPoints), 0);
      if (available < points) {
        throw new AppError(409, 'INSUFFICIENT_LOYALTY_POINTS', 'Customer does not have enough unexpired loyalty points');
      }

      const ledgerEntry = await dataRepository.redeemLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, description, transaction);
      let remaining = points;
      for (const lot of lots) {
        if (!remaining) break;
        const amount = Math.min(remaining, Number(lot.remainingPoints));
        await records.update(lot, { remainingPoints: Number(lot.remainingPoints) - amount }, { transaction });
        await dataRepository.redeemLoyaltyPointRedemptionAllocationCreate(allocationModel, ledgerEntry, lot, amount, transaction);
        remaining -= amount;
      }
      await records.update(customer, {
        loyaltyPoints: Number(customer.loyaltyPoints) - points
      }, { transaction });
      return ledgerEntry;
    },

    async earn({ customer, saleId, points, transaction }) {
      await expireCustomer(customer, transaction);
      await ensureLegacyLot(customer, transaction);
      const ledgerEntry = await dataRepository.earnLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, transaction);
      await dataRepository.earnLoyaltyPointLotCreate(lotModel, customer, ledgerEntry, points, addMonths, clock, transaction);
      const updatedPoints = Number(customer.loyaltyPoints) + points;
      await records.update(customer, { loyaltyPoints: updatedPoints }, { transaction });
      return updatedPoints;
    },

    async restoreFailedRedemption({ customer, saleId, points, transaction }) {
      if (!points) return 0;
      const redemption = await dataRepository.restoreFailedRedemptionLoyaltyTransactionFindOne(loyaltyTransactionModel, customer, saleId, transaction);
      const allocations = redemption
        ? await dataRepository.restoreFailedRedemptionLoyaltyPointRedemptionAllocationFindAll(allocationModel, redemption, transaction)
        : [];
      let restored = 0;
      let expired = 0;
      const now = clock();
      for (const allocation of allocations) {
        const lot = await dataRepository.restoreFailedRedemptionLoyaltyPointLotFindByPk(lotModel, allocation, transaction);
        const amount = Number(allocation.points);
        if (!lot) continue;
        if (lot.expiresAt && new Date(lot.expiresAt) <= now) {
          expired += amount;
          continue;
        }
        await records.update(lot, {
          remainingPoints: Number(lot.remainingPoints) + amount
        }, { transaction });
        restored += amount;
      }
      if (!allocations.length) {
        restored = points;
        await dataRepository.restoreFailedRedemptionLoyaltyPointLotCreate(lotModel, customer, restored, transaction);
      }
      if (restored || expired) {
        await dataRepository.restoreFailedRedemptionLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, restored, transaction);
        if (expired) {
          await dataRepository.restoreFailedRedemptionLoyaltyTransactionCreate2(loyaltyTransactionModel, customer, saleId, expired, transaction);
        }
        const updatedBalance = Number(customer.loyaltyPoints) + restored;
        const policy = await policyProvider(transaction);
        await records.update(customer, {
          loyaltyPoints: updatedBalance,
          membershipTier: tierFor(updatedBalance, policy)
        }, { transaction });
      }
      return restored;
    }
  };
}

export const loyaltyPointsService = createLoyaltyPointsService();
