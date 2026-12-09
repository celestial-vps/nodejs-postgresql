import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosRiskControlService } from '../src/services/pos-risk-control-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

const requesterId = '00000000-0000-4000-8000-000000000001';
const approverId = '00000000-0000-4000-8000-000000000002';
const saleId = '00000000-0000-4000-8000-000000000003';
const voidId = '00000000-0000-4000-8000-000000000004';
const transaction = { LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } };

function fixture() {
  const voidRequests = [];
  const reviews = [];
  const reviewEvents = [];
  const serviceModels = {
      Sale: {
        async findByPk() { return sale; },
        async findAll() {
          return [{ id: saleId, subtotal: '100.00', discountAmount: '15.00', discountType: 'amount', discountValue: '15.00', createdAt: new Date() }];
        }
      },
      SaleItem: {},
      SaleReturn: {
        async findOne() { return null; },
        async findAll() {
          return [{
            id: '00000000-0000-4000-8000-000000000007',
            saleId,
            refundAmount: '20.00',
            reason: 'Barang rusak',
            createdAt: new Date(),
            sale: { total: '100.00' }
          }];
        },
        async findByPk() { return { id: saleId }; }
      },
      SaleReturnLine: {},
      SaleVoidRequest: {
        async findOne() { return voidRequests.find((row) => row.status === 'pending') ?? null; },
        async findAndCountAll() { return { rows: voidRequests, count: voidRequests.length }; },
        async findAll() { return voidRequests; },
        async create(values) {
          const row = {
            ...values,
            async update(updates) { Object.assign(this, updates); }
          };
          voidRequests.push(row);
          return row;
        },
        async findByPk(id) { return voidRequests.find((row) => row.id === id) ?? null; }
      },
      PosTransactionReview: {
        async findAll() { return reviews; },
        async findOne({ where }) { return reviews.find((row) => row.eventType === where.eventType && row.eventId === where.eventId) ?? null; },
        async create(values) {
          const row = { ...values, async update(updates) { Object.assign(this, updates); } };
          reviews.push(row);
          return row;
        }
      },
      PosTransactionReviewEvent: {
        async create(values) { reviewEvents.push(values); return values; }
      },
      InventoryEvent: { async findOne() { return { id: '00000000-0000-4000-8000-000000000008' }; } },
      InventoryMovement: { async findAll() { return []; } },
      InventorySerial: {},
      FulfillmentOrder: { async findOne() { return null; } },
      User: {}
  };
  let sale = {
    id: saleId,
    userId: requesterId,
    status: 'done',
    paymentMethod: 'cash',
    subtotal: '100.00',
    total: '100.00',
    items: [{ id: '00000000-0000-4000-8000-000000000005', productId: '00000000-0000-4000-8000-000000000006', quantity: 1 }],
    async update(values) { Object.assign(this, values); }
  };
  const service = createPosRiskControlService({
    db: { async transaction(work) { return work(transaction); } },
    models: serviceModels,
    returnService: {
      async create(options) {
        assert.equal(options.transaction, transaction);
        assert.equal(options.input.items[0].restock, true);
        return { id: '00000000-0000-4000-8000-000000000009' };
      }
    }
  });
  return { service, voidRequests, reviews, reviewEvents, currentSale: () => sale, models: serviceModels };
}

test('void requests require a reason and only the requester cannot approve their own request', async () => {
  const { service, voidRequests } = fixture();
  await assert.rejects(
    () => service.requestSaleVoid({ saleId, reason: '  ', actor: { id: requesterId, role: 'cashier' } }),
    { code: 'SALE_VOID_REASON_REQUIRED' }
  );
  const created = await service.requestSaleVoid({
    saleId,
    reason: 'Duplicate checkout',
    actor: { id: requesterId, role: 'cashier' }
  });
  assert.equal(created.status, 'pending');
  assert.equal(created.reason, 'Duplicate checkout');
  assert.equal(voidRequests.length, 1);
  await assert.rejects(
    () => service.decideSaleVoid({ id: created.id, status: 'approved', decisionNote: 'OK', actorId: requesterId }),
    { code: 'SELF_APPROVAL_FORBIDDEN' }
  );
});

test('approved void performs a full return in the approval transaction and marks the sale voided', async () => {
  const { service, voidRequests, currentSale } = fixture();
  const created = await service.requestSaleVoid({
    saleId,
    reason: 'Duplicate checkout',
    actor: { id: requesterId, role: 'cashier' }
  });
  const result = await service.decideSaleVoid({
    id: created.id,
    status: 'approved',
    decisionNote: 'Verified duplicate transaction',
    actorId: approverId
  });
  assert.equal(result.status, 'approved');
  assert.equal(result.saleReturnId, '00000000-0000-4000-8000-000000000009');
  assert.equal(currentSale().status, 'voided');
  assert.equal(voidRequests[0].decisionBy, approverId);
});

test('anomaly review explains refund and high-discount signals and records review notes', async () => {
  const { service, reviews, reviewEvents } = fixture();
  const page = await service.listAnomalies({ page: 1, limit: 20, status: 'open' });
  assert.deepEqual(new Set(page.data.map((entry) => entry.eventType)), new Set(['refund', 'discount']));
  assert.match(page.data.find((entry) => entry.eventType === 'refund').explanation, /20\.0%.*Barang rusak/);
  assert.match(page.data.find((entry) => entry.eventType === 'discount').explanation, /15\.0%.*ambang review 10%/);

  const reviewed = await service.reviewAnomaly({
    eventType: 'refund',
    eventId: page.data.find((entry) => entry.eventType === 'refund').eventId,
    status: 'reviewed',
    note: 'Retur sesuai bukti barang rusak',
    actorId: approverId
  });
  assert.equal(reviewed.status, 'reviewed');
  assert.equal(reviews.length, 1);
  assert.equal(reviewEvents.length, 1);
});

test('void and anomaly schemas require meaningful reasons and decision notes', () => {
  assert.ok(requestSchemas.saleVoidRequestCreate.validate({ reason: '  ' }).error);
  assert.ok(requestSchemas.saleVoidDecision.validate({ status: 'approved' }).error);
  assert.ok(requestSchemas.posTransactionAnomalyReview.validate({
    eventType: 'void',
    eventId: saleId,
    status: 'reviewed',
    note: ''
  }).error);
});
