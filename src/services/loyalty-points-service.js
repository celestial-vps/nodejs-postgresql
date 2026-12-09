import { Op } from 'sequelize';
import {
  Customer,
  LoyaltyPointLot,
  LoyaltyPointRedemptionAllocation,
  LoyaltyTransaction
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { getPosBusinessPolicy } from './pos-business-policy.js';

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
  customerModel = Customer,
  loyaltyTransactionModel = LoyaltyTransaction,
  lotModel = LoyaltyPointLot,
  allocationModel = LoyaltyPointRedemptionAllocation,
  database = Customer.sequelize,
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
    const existing = await lotModel.findOne({
      where: { customerId: customer.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!existing && Number(customer.loyaltyPoints) > 0) {
      await lotModel.create({
        customerId: customer.id,
        earnedPoints: Number(customer.loyaltyPoints),
        remainingPoints: Number(customer.loyaltyPoints),
        expiresAt: null
      }, { transaction });
    }
  }

  async function expireCustomer(customer, transaction, now = clock()) {
    await ensureLegacyLot(customer, transaction);
    const expiredLots = await lotModel.findAll({
      where: {
        customerId: customer.id,
        remainingPoints: { [Op.gt]: 0 },
        expiresAt: { [Op.lte]: now }
      },
      order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const expiredPoints = expiredLots.reduce((total, lot) => total + Number(lot.remainingPoints), 0);
    if (!expiredPoints) return 0;

    for (const lot of expiredLots) {
      const points = Number(lot.remainingPoints);
      await lot.update({ remainingPoints: 0 }, { transaction });
      await loyaltyTransactionModel.create({
        customerId: customer.id,
        points: -points,
        transactionType: 'expire',
        description: `Expired ${points} loyalty points from lot ${lot.id}`
      }, { transaction });
    }
    const updatedBalance = Math.max(0, Number(customer.loyaltyPoints) - expiredPoints);
    const policy = await policyProvider(transaction);
    await customer.update({
      loyaltyPoints: updatedBalance,
      membershipTier: tierFor(updatedBalance, policy)
    }, { transaction });
    return expiredPoints;
  }

  return {
    expireCustomer,

    async expirePoints() {
      const dueLots = await lotModel.findAll({
        attributes: ['customerId'],
        where: {
          remainingPoints: { [Op.gt]: 0 },
          expiresAt: { [Op.lte]: clock() }
        },
        group: ['customerId'],
        raw: true
      });
      let expiredPoints = 0;
      for (const row of dueLots) {
        const expired = await database.transaction(async (transaction) => {
          const customer = await customerModel.findByPk(row.customerId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!customer) return 0;
          return expireCustomer(customer, transaction);
        });
        expiredPoints += expired;
      }
      return { customers: dueLots.length, expiredPoints };
    },

    async redeem({ customer, saleId = null, points, transaction, description }) {
      await expireCustomer(customer, transaction);
      const lots = await lotModel.findAll({
        where: { customerId: customer.id, remainingPoints: { [Op.gt]: 0 } },
        order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      const available = lots.reduce((total, lot) => total + Number(lot.remainingPoints), 0);
      if (available < points) {
        throw new AppError(409, 'INSUFFICIENT_LOYALTY_POINTS', 'Customer does not have enough unexpired loyalty points');
      }

      const ledgerEntry = await loyaltyTransactionModel.create({
        customerId: customer.id,
        saleId,
        points: -points,
        transactionType: 'redeem',
        description: description ?? `Redeemed at POS sale ${saleId}`
      }, { transaction });
      let remaining = points;
      for (const lot of lots) {
        if (!remaining) break;
        const amount = Math.min(remaining, Number(lot.remainingPoints));
        await lot.update({ remainingPoints: Number(lot.remainingPoints) - amount }, { transaction });
        await allocationModel.create({
          loyaltyTransactionId: ledgerEntry.id,
          lotId: lot.id,
          points: amount
        }, { transaction });
        remaining -= amount;
      }
      await customer.update({
        loyaltyPoints: Number(customer.loyaltyPoints) - points
      }, { transaction });
      return ledgerEntry;
    },

    async earn({ customer, saleId, points, transaction }) {
      await expireCustomer(customer, transaction);
      await ensureLegacyLot(customer, transaction);
      const ledgerEntry = await loyaltyTransactionModel.create({
        customerId: customer.id,
        saleId,
        points,
        transactionType: 'earn',
        description: `Earned from POS sale ${saleId}`
      }, { transaction });
      await lotModel.create({
        customerId: customer.id,
        sourceTransactionId: ledgerEntry.id,
        earnedPoints: points,
        remainingPoints: points,
        expiresAt: addMonths(clock(), 12)
      }, { transaction });
      const updatedPoints = Number(customer.loyaltyPoints) + points;
      await customer.update({ loyaltyPoints: updatedPoints }, { transaction });
      return updatedPoints;
    },

    async restoreFailedRedemption({ customer, saleId, points, transaction }) {
      if (!points) return 0;
      const redemption = await loyaltyTransactionModel.findOne({
        where: { customerId: customer.id, saleId, transactionType: 'redeem' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      const allocations = redemption
        ? await allocationModel.findAll({
            where: { loyaltyTransactionId: redemption.id },
            transaction
          })
        : [];
      let restored = 0;
      let expired = 0;
      const now = clock();
      for (const allocation of allocations) {
        const lot = await lotModel.findByPk(allocation.lotId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const amount = Number(allocation.points);
        if (!lot) continue;
        if (lot.expiresAt && new Date(lot.expiresAt) <= now) {
          expired += amount;
          continue;
        }
        await lot.update({
          remainingPoints: Number(lot.remainingPoints) + amount
        }, { transaction });
        restored += amount;
      }
      if (!allocations.length) {
        restored = points;
        await lotModel.create({
          customerId: customer.id,
          earnedPoints: restored,
          remainingPoints: restored,
          expiresAt: null
        }, { transaction });
      }
      if (restored || expired) {
        await loyaltyTransactionModel.create({
          customerId: customer.id,
          saleId,
          points,
          transactionType: 'reverse',
          description: `Reversed redemption after failed POS sale ${saleId}; ${restored} points restored`
        }, { transaction });
        if (expired) {
          await loyaltyTransactionModel.create({
            customerId: customer.id,
            saleId,
            points: -expired,
            transactionType: 'expire',
            description: `Expired ${expired} loyalty points after failed POS sale ${saleId}`
          }, { transaction });
        }
        const updatedBalance = Number(customer.loyaltyPoints) + restored;
        const policy = await policyProvider(transaction);
        await customer.update({
          loyaltyPoints: updatedBalance,
          membershipTier: tierFor(updatedBalance, policy)
        }, { transaction });
      }
      return restored;
    }
  };
}

export const loyaltyPointsService = createLoyaltyPointsService();
