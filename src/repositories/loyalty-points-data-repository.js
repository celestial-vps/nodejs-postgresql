import { Op } from 'sequelize';
import { Customer, LoyaltyTransaction, LoyaltyPointLot, LoyaltyPointRedemptionAllocation } from '../config/models.js';
/**
 * Sequelize model code of loyalty-points-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class LoyaltyPointsDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Customer, LoyaltyTransaction, LoyaltyPointLot, LoyaltyPointRedemptionAllocation };
  ensureLegacyLotLoyaltyPointLotFindOne(lotModel, customer, transaction) {
    return lotModel.findOne({
      where: { customerId: customer.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  ensureLegacyLotLoyaltyPointLotCreate(lotModel, customer, transaction) {
    return lotModel.create({
        customerId: customer.id,
        earnedPoints: Number(customer.loyaltyPoints),
        remainingPoints: Number(customer.loyaltyPoints),
        expiresAt: null
      }, { transaction });
  }
  expireCustomerLoyaltyPointLotFindAll(lotModel, customer, now, transaction) {
    return lotModel.findAll({
      where: {
        customerId: customer.id,
        remainingPoints: { [Op.gt]: 0 },
        expiresAt: { [Op.lte]: now }
      },
      order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  expireCustomerLoyaltyTransactionCreate(loyaltyTransactionModel, customer, points, lot, transaction) {
    return loyaltyTransactionModel.create({
        customerId: customer.id,
        points: -points,
        transactionType: 'expire',
        description: `Expired ${points} loyalty points from lot ${lot.id}`
      }, { transaction });
  }
  expirePointsLoyaltyPointLotFindAll(lotModel, clock) {
    return lotModel.findAll({
        attributes: ['customerId'],
        where: {
          remainingPoints: { [Op.gt]: 0 },
          expiresAt: { [Op.lte]: clock() }
        },
        group: ['customerId'],
        raw: true
      });
  }
  expirePointsCustomerFindByPk(customerModel, row, transaction) {
    return customerModel.findByPk(row.customerId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  redeemLoyaltyPointLotFindAll(lotModel, customer, transaction) {
    return lotModel.findAll({
        where: { customerId: customer.id, remainingPoints: { [Op.gt]: 0 } },
        order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  redeemLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, description, transaction) {
    return loyaltyTransactionModel.create({
        customerId: customer.id,
        saleId,
        points: -points,
        transactionType: 'redeem',
        description: description ?? `Redeemed at POS sale ${saleId}`
      }, { transaction });
  }
  redeemLoyaltyPointRedemptionAllocationCreate(allocationModel, ledgerEntry, lot, amount, transaction) {
    return allocationModel.create({
          loyaltyTransactionId: ledgerEntry.id,
          lotId: lot.id,
          points: amount
        }, { transaction });
  }
  earnLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, transaction) {
    return loyaltyTransactionModel.create({
        customerId: customer.id,
        saleId,
        points,
        transactionType: 'earn',
        description: `Earned from POS sale ${saleId}`
      }, { transaction });
  }
  earnLoyaltyPointLotCreate(lotModel, customer, ledgerEntry, points, addMonths, clock, transaction) {
    return lotModel.create({
        customerId: customer.id,
        sourceTransactionId: ledgerEntry.id,
        earnedPoints: points,
        remainingPoints: points,
        expiresAt: addMonths(clock(), 12)
      }, { transaction });
  }
  restoreFailedRedemptionLoyaltyTransactionFindOne(loyaltyTransactionModel, customer, saleId, transaction) {
    return loyaltyTransactionModel.findOne({
        where: { customerId: customer.id, saleId, transactionType: 'redeem' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  restoreFailedRedemptionLoyaltyPointRedemptionAllocationFindAll(allocationModel, redemption, transaction) {
    return allocationModel.findAll({
            where: { loyaltyTransactionId: redemption.id },
            transaction
          });
  }
  restoreFailedRedemptionLoyaltyPointLotFindByPk(lotModel, allocation, transaction) {
    return lotModel.findByPk(allocation.lotId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  restoreFailedRedemptionLoyaltyPointLotCreate(lotModel, customer, restored, transaction) {
    return lotModel.create({
          customerId: customer.id,
          earnedPoints: restored,
          remainingPoints: restored,
          expiresAt: null
        }, { transaction });
  }
  restoreFailedRedemptionLoyaltyTransactionCreate(loyaltyTransactionModel, customer, saleId, points, restored, transaction) {
    return loyaltyTransactionModel.create({
          customerId: customer.id,
          saleId,
          points,
          transactionType: 'reverse',
          description: `Reversed redemption after failed POS sale ${saleId}; ${restored} points restored`
        }, { transaction });
  }
  restoreFailedRedemptionLoyaltyTransactionCreate2(loyaltyTransactionModel, customer, saleId, expired, transaction) {
    return loyaltyTransactionModel.create({
            customerId: customer.id,
            saleId,
            points: -expired,
            transactionType: 'expire',
            description: `Expired ${expired} loyalty points after failed POS sale ${saleId}`
          }, { transaction });
  }
}
