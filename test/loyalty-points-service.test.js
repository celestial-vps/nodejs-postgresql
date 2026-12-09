import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoyaltyPointsService } from '../src/services/loyalty-points-service.js';

const transaction = { LOCK: { UPDATE: 'UPDATE' } };

test('redeems unexpired points from the earliest-expiring lots and records allocations', async () => {
  const firstLot = {
    id: 'lot-first',
    remainingPoints: 5,
    async update(values) { Object.assign(this, values); }
  };
  const secondLot = {
    id: 'lot-second',
    remainingPoints: 10,
    async update(values) { Object.assign(this, values); }
  };
  const allocations = [];
  const customer = {
    id: 'customer-1',
    loyaltyPoints: 15,
    async update(values) { Object.assign(this, values); }
  };
  const service = createLoyaltyPointsService({
    customerModel: {},
    loyaltyTransactionModel: {
      async create(values) { return { id: 'redemption-1', ...values }; }
    },
    lotModel: {
      async findOne() { return firstLot; },
      async findAll(options) {
        return options.where.expiresAt
          ? []
          : [firstLot, secondLot];
      }
    },
    allocationModel: {
      async create(values) { allocations.push(values); }
    },
    clock: () => new Date('2026-01-01T00:00:00.000Z')
  });

  await service.redeem({ customer, saleId: 'sale-1', points: 7, transaction });

  assert.equal(firstLot.remainingPoints, 0);
  assert.equal(secondLot.remainingPoints, 8);
  assert.equal(customer.loyaltyPoints, 8);
  assert.deepEqual(allocations, [
    { loyaltyTransactionId: 'redemption-1', lotId: 'lot-first', points: 5 },
    { loyaltyTransactionId: 'redemption-1', lotId: 'lot-second', points: 2 }
  ]);
});

test('expires remaining points once and subtracts the matching customer balance', async () => {
  const expiredLot = {
    id: 'lot-expired',
    remainingPoints: 6,
    async update(values) { Object.assign(this, values); }
  };
  const entries = [];
  const customer = {
    id: 'customer-1',
    loyaltyPoints: 11,
    async update(values) { Object.assign(this, values); }
  };
  const service = createLoyaltyPointsService({
    customerModel: { async findByPk() { return customer; } },
    loyaltyTransactionModel: { async create(values) { entries.push(values); } },
    lotModel: {
      async findOne() { return expiredLot; },
      async findAll(options) {
        if (options.attributes) return [{ customerId: customer.id }];
        return [expiredLot];
      }
    },
    allocationModel: {},
    database: { async transaction(callback) { return callback(transaction); } },
    policyProvider: async () => ({
      silverTierPoints: 10,
      goldTierPoints: 20,
      platinumTierPoints: 30
    }),
    clock: () => new Date('2026-02-01T00:00:00.000Z')
  });

  assert.deepEqual(await service.expirePoints(), { customers: 1, expiredPoints: 6 });
  assert.equal(customer.loyaltyPoints, 5);
  assert.equal(expiredLot.remainingPoints, 0);
  assert.deepEqual(entries, [{
    customerId: 'customer-1',
    points: -6,
    transactionType: 'expire',
    description: 'Expired 6 loyalty points from lot lot-expired'
  }]);
});

test('new earnings expire after twelve calendar months', async () => {
  const createdLots = [];
  const customer = {
    id: 'customer-1',
    loyaltyPoints: 0,
    async update(values) { Object.assign(this, values); }
  };
  const service = createLoyaltyPointsService({
    customerModel: {},
    loyaltyTransactionModel: {
      async create(values) { return { id: 'earn-1', ...values }; }
    },
    lotModel: {
      async findOne() { return null; },
      async findAll() { return []; },
      async create(values) { createdLots.push(values); }
    },
    allocationModel: {},
    clock: () => new Date('2024-02-29T08:30:00.000Z')
  });

  const balance = await service.earn({ customer, saleId: 'sale-1', points: 4, transaction });

  assert.equal(balance, 4);
  assert.equal(createdLots[0].expiresAt.toISOString(), '2025-02-28T08:30:00.000Z');
});

