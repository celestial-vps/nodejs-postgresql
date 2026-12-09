import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoyaltyRewardService } from '../src/services/loyalty-reward-service.js';
import { loyaltyRewardSchemas } from '../src/dto/loyalty-reward-schemas.js';

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const customer = { id: 'customer-1', userId: 'user-1', active: true };

test('reward redemption atomically consumes points and quota and is idempotent', async () => {
  const reward = {
    id: 'reward-1',
    name: 'Voucher',
    pointsCost: 25,
    quota: 2,
    redemptionCount: 0,
    active: true,
    startsAt: new Date('2026-01-01T00:00:00.000Z'),
    expiresAt: null,
    async update(values) { Object.assign(this, values); }
  };
  const redemptions = [];
  let pointRedemptions = 0;
  const service = createLoyaltyRewardService({
    database: { async transaction(callback) { return callback(transaction); } },
    customerModel: { async findOne() { return customer; } },
    rewardModel: { async findByPk() { return reward; } },
    redemptionModel: {
      async findOne({ where }) {
        return redemptions.find((row) =>
          row.customerId === where.customerId && row.idempotencyKey === where.idempotencyKey) ?? null;
      },
      async create(values) {
        const row = { ...values };
        redemptions.push(row);
        return row;
      }
    },
    pointsService: {
      async redeem(input) {
        pointRedemptions += 1;
        assert.equal(input.points, 25);
        assert.equal(input.saleId, null);
        return { id: 'loyalty-entry-1' };
      }
    },
    clock: () => new Date('2026-05-01T00:00:00.000Z')
  });

  const first = await service.redeem({
    userId: 'user-1',
    rewardId: 'reward-1',
    idempotencyKey: 'request-key-0001'
  });
  const retry = await service.redeem({
    userId: 'user-1',
    rewardId: 'reward-1',
    idempotencyKey: 'request-key-0001'
  });

  assert.equal(first.id, retry.id);
  assert.equal(reward.redemptionCount, 1);
  assert.equal(pointRedemptions, 1);
});

test('reward schema rejects an expiration before the start date', () => {
  const result = loyaltyRewardSchemas.create.validate({
    name: 'Voucher',
    pointsCost: 25,
    quota: 2,
    startsAt: '2026-06-02T00:00:00.000Z',
    expiresAt: '2026-06-01T00:00:00.000Z'
  });
  assert.ok(result.error);
});
