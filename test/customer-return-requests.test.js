import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerReturnRequestService } from '../src/services/customer-return-request-service.js';

const userId = '00000000-0000-4000-8000-000000000001';
const customerId = '00000000-0000-4000-8000-000000000002';
const saleId = '00000000-0000-4000-8000-000000000003';
const itemId = '00000000-0000-4000-8000-000000000004';
const input = {
  reason: 'Barang rusak',
  items: [{ saleItemId: itemId, quantity: 1, restock: false }]
};

function fixture({ existingPending = null, saleCustomerId = customerId } = {}) {
  const requests = [];
  let reviewRecord;
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const service = createCustomerReturnRequestService({
    db: { async transaction(callback) { return callback(transaction); } },
    requestModel: {
      async findOne({ where }) {
        if (where.idempotencyKey) return requests.find((row) => row.idempotencyKey === where.idempotencyKey) ?? null;
        if (where.status === 'pending') return existingPending;
        return null;
      },
      async create(values) {
        const row = { ...values, createdAt: new Date(), updatedAt: new Date(), get() { return { ...this }; } };
        requests.push(row);
        return row;
      },
      async findByPk() { return reviewRecord; }
    },
    customerModel: { async findOne() { return { id: customerId, active: true }; } },
    saleModel: {
      async findByPk() {
        return {
          id: saleId,
          customerId: saleCustomerId,
          status: 'done',
          items: [{ id: itemId, quantity: 2, productName: 'Kopi' }]
        };
      }
    },
    returnLineModel: { async findAll() { return []; } },
    notificationModel: { async create() {} },
    returnService: {
      async getReturnableSale() {
        return {
          items: [{
            id: itemId,
            returnableQuantity: 2,
            requiresSerials: false,
            returnableSerialNumbers: []
          }]
        };
      },
      async create(options) {
        assert.equal(options.transaction, transaction);
        return { id: '00000000-0000-4000-8000-000000000005' };
      }
    },
    clock: () => new Date('2026-12-08T00:00:00.000Z')
  });
  return {
    service,
    requests,
    setReviewRecord(value) { reviewRecord = value; }
  };
}

test('customer return request is created only for an owned completed sale', async () => {
  const { service, requests } = fixture();
  const created = await service.createMine(userId, saleId, input, 'return-request-key');
  assert.equal(created.status, 'pending');
  assert.equal(created.saleId, saleId);
  assert.equal(requests.length, 1);

  const notOwned = fixture({ saleCustomerId: '00000000-0000-4000-8000-000000000099' });
  await assert.rejects(
    () => notOwned.service.createMine(userId, saleId, input, 'another-request-key'),
    { code: 'SALE_NOT_RETURNABLE' }
  );
});

test('return request idempotency replays identical submissions and rejects changed payloads', async () => {
  const { service } = fixture();
  const first = await service.createMine(userId, saleId, input, 'return-request-key');
  const replay = await service.createMine(userId, saleId, input, 'return-request-key');
  assert.equal(first.id, replay.id);
  await assert.rejects(
    () => service.createMine(userId, saleId, { ...input, reason: 'Alasan berbeda' }, 'return-request-key'),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );
  await assert.rejects(
    () => service.createMine(userId, '00000000-0000-4000-8000-000000000099', input, 'return-request-key'),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );
});

test('approval creates the actual return in the decision transaction', async () => {
  const { service, setReviewRecord } = fixture();
  const record = {
    id: '00000000-0000-4000-8000-000000000006',
    saleId,
    customerId,
    requestData: input,
    status: 'pending',
    get() { return { ...this }; },
    async update(values) { Object.assign(this, values); }
  };
  setReviewRecord(record);

  const result = await service.review(record.id, { status: 'approved' }, userId);
  assert.equal(result.status, 'approved');
  assert.equal(result.saleReturnId, '00000000-0000-4000-8000-000000000005');
});
