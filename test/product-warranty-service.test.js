import assert from 'node:assert/strict';
import test from 'node:test';
import { createProductWarrantyService } from '../src/services/product-warranty-service.js';

function createHarness({
  now = new Date('2026-04-01T00:00:00.000Z'),
  saleDate = new Date('2026-01-01T00:00:00.000Z'),
  warrantyDays = 180,
  saleQuantity = 2,
  existingClaims = []
} = {}) {
  const claims = [...existingClaims];
  const events = [];
  const customer = { id: 'customer-1' };
  const sale = { id: 'sale-1', status: 'done', customerId: customer.id, createdAt: saleDate };
  const saleItem = { id: 'sale-item-1', saleId: sale.id, quantity: saleQuantity, warrantyDays };
  const claimModel = {
    async findOne({ where }) {
      return claims.find((claim) => claim.idempotencyKey === where.idempotencyKey) ?? null;
    },
    async findAll({ where }) {
      return claims.filter((claim) => claim.saleItemId === where.saleItemId && claim.status !== 'rejected');
    },
    async create(values) {
      const claim = { ...values };
      claims.push(claim);
      return claim;
    },
    async findByPk(id) {
      const claim = claims.find((item) => item.id === id);
      if (!claim) return null;
      return {
        ...claim,
        sale,
        saleItem,
        customer,
        history: events.filter((event) => event.claimId === claim.id)
      };
    }
  };
  const eventModel = {
    async create(values) {
      events.push(values);
      return values;
    }
  };
  return {
    claims,
    events,
    service: createProductWarrantyService({
      db: { transaction: (work) => work({ LOCK: { UPDATE: 'UPDATE' } }) },
      customerModel: { findOne: async () => customer },
      claimModel,
      eventModel,
      saleModel: { findByPk: async () => sale },
      saleItemModel: { findOne: async () => saleItem },
      clock: () => now
    })
  };
}

test('customers can claim eligible sold units and retries are idempotent', async () => {
  const harness = createHarness();
  const input = {
    saleId: 'sale-1',
    saleItemId: 'sale-item-1',
    quantity: 1,
    issueDescription: 'Produk tidak dapat dinyalakan'
  };

  const created = await harness.service.createMine('user-1', input, 'claim-key-1');
  const retried = await harness.service.createMine('user-1', input, 'claim-key-1');

  assert.equal(created.status, 'submitted');
  assert.equal(created.warrantyDays, 180);
  assert.equal(created.history.length, 1);
  assert.equal(retried.id, created.id);
  assert.equal(harness.claims.length, 1);
  assert.equal(harness.events.length, 1);
});

test('warranty claims reject expired coverage and excess unit claims', async () => {
  const expired = createHarness({ now: new Date('2027-01-01T00:00:00.000Z'), warrantyDays: 30 });
  const input = {
    saleId: 'sale-1',
    saleItemId: 'sale-item-1',
    quantity: 1,
    issueDescription: 'Produk rusak'
  };
  await assert.rejects(expired.service.createMine('user-1', input, 'expired-key'), {
    code: 'WARRANTY_EXPIRED'
  });

  const fullQuantity = createHarness({
    existingClaims: [{ id: 'claim-previous', saleItemId: 'sale-item-1', quantity: 1, status: 'inspection' }],
    saleQuantity: 1
  });
  await assert.rejects(fullQuantity.service.createMine('user-1', input, 'quantity-key'), {
    code: 'WARRANTY_QUANTITY_EXCEEDED'
  });
});
