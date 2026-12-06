import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createPosExtendedService } from '../src/services/pos-extended-service.js';
import { createSaleService } from '../src/services/sale-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';
import { defaultPosBusinessPolicy } from '../src/services/pos-business-policy.js';
import { AppError } from '../src/utils/errors.js';

const userId = '00000000-0000-4000-8000-000000000001';
const productId = '00000000-0000-4000-8000-000000000002';

function fakeTransaction(work) {
  return work({ LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } });
}

function offlineSale(amountPaid = '100.00') {
  return {
    items: [{ productId, quantity: 1 }],
    discount: { type: 'amount', value: '0' },
    amountPaid,
    paymentMethod: 'cash'
  };
}

test('offline queue replays only the same keyed payload and sync leaves payment pending', async () => {
  const rows = new Map();
  let createCount = 0;
  let saleCreateCount = 0;
  const models = {
    PosOfflineSubmission: {
      async findOne({ where }) { return [...rows.values()].find((row) => row.userId === where.userId && row.idempotencyKey === where.idempotencyKey) ?? null; },
      async create(input) {
        createCount += 1;
        const row = { ...input, attempts: 0, update(values) { Object.assign(this, values); } };
        rows.set(row.id, row);
        return row;
      },
      async findByPk(id) { return rows.get(id) ?? null; },
      async update(values, { where }) {
        Object.assign(rows.get(where.id), values);
      }
    }
  };
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models,
    saleCreator: async (request) => {
      saleCreateCount += 1;
      assert.equal(request.idempotencyKey, 'offline-checkout-0001');
      return { id: '00000000-0000-4000-8000-000000000099', status: 'waiting' };
    }
  });
  const request = { userId, idempotencyKey: 'offline-checkout-0001', sale: offlineSale() };
  const first = await service.enqueueOfflineSale(request);
  const replay = await service.enqueueOfflineSale(request);
  assert.equal(first.id, replay.id);
  assert.equal(createCount, 1);
  await assert.rejects(
    () => service.enqueueOfflineSale({ ...request, sale: offlineSale('110.00') }),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  const synced = await service.syncOfflineSubmission({
    id: first.id,
    userId,
    requester: { id: userId, role: 'cashier' }
  });
  assert.equal(synced.status, 'payment_pending');
  assert.equal(synced.saleId, '00000000-0000-4000-8000-000000000099');
  assert.equal(saleCreateCount, 1);
  assert.equal(requestSchemas.saleCreate.validate(offlineSale()).error, undefined);
});

test('offline replay marks stock and validation conflicts for review instead of auto-retrying', async () => {
  const submission = {
    id: 'offline-1',
    userId,
    idempotencyKey: 'offline-checkout-review',
    payload: offlineSale(),
    status: 'queued',
    attempts: 0,
    async update(values) { Object.assign(this, values); }
  };
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models: {
      PosOfflineSubmission: {
        async findByPk() { return submission; },
        async update(values) { Object.assign(submission, values); }
      }
    },
    saleCreator: async () => {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Stock changed since checkout');
    }
  });
  const result = await service.syncOfflineSubmission({
    id: submission.id,
    userId,
    requester: { id: userId, role: 'cashier' }
  });
  assert.equal(result.status, 'needs_review');
  assert.equal(result.errorCode, 'INSUFFICIENT_STOCK');
  await assert.rejects(service.syncOfflineSubmission({
    id: submission.id,
    userId,
    requester: { id: userId, role: 'cashier' }
  }), { code: 'OFFLINE_REQUIRES_REVIEW' });
  assert.equal(submission.attempts, 1);
});

test('manual settlement CSV matches reference and amount without changing payment status', async () => {
  const persistedRows = [];
  const importRecord = {
    id: '00000000-0000-4000-8000-000000000020',
    async update(values) { Object.assign(this, values); }
  };
  const models = {
    PaymentSettlementImport: {
      async create(input) { Object.assign(importRecord, input); return importRecord; },
      async findByPk(_id, { include }) {
        assert.equal(include[0].as, 'rows');
        return { ...importRecord, rows: persistedRows };
      }
    },
    PaymentSettlementRow: { async bulkCreate(rows) { persistedRows.push(...rows); } },
    Sale: {
      async findOne({ where }) {
        const reference = where[Op.or]?.[0]?.paymentReference;
        if (reference === 'payment-123') {
          return { id: 'sale-1', status: 'done', paymentMethod: 'card', total: '100.00' };
        }
        if (reference === 'pending-ref') {
          return { id: 'sale-2', status: 'waiting', paymentMethod: 'bank_transfer', total: '50.00' };
        }
        return null;
      }
    }
  };
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models
  });
  const batch = await service.importSettlementCsv({
    sourceName: 'Bank export',
    actorId: userId,
    csv: [
      'reference,payment_method,amount,paid_at',
      'payment-123,card,100.00,2026-12-01T10:00:00Z',
      'pending-ref,bank_transfer,50.00,2026-12-01T10:01:00Z',
      'missing-ref,cash,20.00,2026-12-01T10:02:00Z'
    ].join('\n')
  });
  assert.equal(batch.matchedCount, 1);
  assert.equal(batch.unmatchedCount, 2);
  assert.deepEqual(batch.rows.map((row) => row.status), ['matched', 'unmatched', 'unmatched']);
  assert.match(batch.rows[1].note, /does not confirm payment/);
});

test('Xendit sync matches sale and invoice references idempotently without changing POS sales', async () => {
  const saleId = '00000000-0000-4000-8000-000000000101';
  const sales = [
    { id: saleId, status: 'done', paymentReference: 'invoice-101', total: '100.00' },
    { id: '00000000-0000-4000-8000-000000000102', status: 'done', paymentReference: 'invoice-102', total: '40.00' }
  ];
  const imports = new Map();
  const persistedRows = new Map();
  let providerCalls = 0;
  const transactions = [
    {
      id: 'xendit-tx-1', reference_id: saleId, product_id: 'invoice-101',
      amount: 100, currency: 'IDR', cashflow: 'MONEY_IN', status: 'SUCCESS',
      settlement_status: 'SETTLED', channel_code: 'QRIS', created: '2026-02-01T04:00:00Z'
    },
    {
      id: 'xendit-tx-2', reference_id: 'external-102', product_id: 'invoice-102',
      amount: 40, currency: 'IDR', cashflow: 'MONEY_IN', status: 'SUCCESS',
      settlement_status: 'PENDING', channel_code: 'VIRTUAL_ACCOUNT'
    },
    {
      id: 'xendit-tx-3', reference_id: saleId, product_id: 'invoice-101',
      amount: 100, currency: 'IDR', cashflow: 'MONEY_IN', status: 'SUCCESS',
      settlement_status: 'SETTLED'
    },
    {
      id: 'xendit-tx-conflict', reference_id: saleId, product_id: 'invoice-102',
      amount: 100, currency: 'IDR', cashflow: 'MONEY_IN', status: 'SUCCESS',
      settlement_status: 'SETTLED'
    },
    {
      id: 'xendit-tx-pending', reference_id: saleId, product_id: 'invoice-101',
      amount: 100, currency: 'IDR', cashflow: 'MONEY_IN', status: 'PENDING',
      settlement_status: 'PENDING'
    }
  ];
  const models = {
    PaymentSettlementImport: {
      async findOne({ where }) {
        return imports.get(where.providerSyncKey) ?? null;
      },
      async create(input) {
        const record = { ...input };
        imports.set(input.providerSyncKey, record);
        return record;
      },
      async findByPk(id) {
        const record = [...imports.values()].find((item) => item.id === id);
        return { ...record, rows: persistedRows.get(id) ?? [] };
      }
    },
    PaymentSettlementRow: {
      async bulkCreate(rows) {
        persistedRows.set(rows[0]?.importId, rows);
      },
      async findAll({ where }) {
        const ids = where.providerTransactionId[Op.in];
        return [...persistedRows.values()].flat()
          .filter((row) => ids.includes(row.providerTransactionId));
      }
    },
    Sale: {
      async findAll({ where }) {
        const conditions = where[Op.or];
        const ids = conditions.find((item) => item.id)?.id[Op.in] ?? [];
        const refs = conditions.find((item) => item.paymentReference)?.paymentReference[Op.in] ?? [];
        return sales.filter((sale) => ids.includes(sale.id) || refs.includes(sale.paymentReference));
      }
    }
  };
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models,
    xenditTransactionProvider: {
      async listTransactions() {
        providerCalls += 1;
        return transactions;
      }
    }
  });
  const request = {
    from: '2026-02-01',
    to: '2026-02-01',
    idempotencyKey: '00000000-0000-4000-8000-000000000201',
    actorId: userId
  };
  const result = await service.syncXenditSettlements(request);
  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 3);
  assert.deepEqual(result.rows.map((row) => row.status), ['unmatched', 'matched', 'unmatched', 'unmatched']);
  assert.equal(result.rows[1].saleId, sales[1].id);
  assert.equal(result.rows[1].providerTransactionId, 'xendit-tx-2');
  assert.match(result.rows[1].note, /not verified/);
  assert.equal(result.rows[0].note, 'Multiple Xendit transactions map to this POS sale; review the captures manually');
  assert.equal(result.rows[3].note, 'Xendit sale and invoice references point to different POS sales');
  assert.equal((await service.syncXenditSettlements(request)).id, result.id);
  assert.equal(providerCalls, 1);
  const repeatedImport = await service.syncXenditSettlements({
    ...request,
    idempotencyKey: '00000000-0000-4000-8000-000000000202'
  });
  assert.equal(repeatedImport.matchedCount, 0);
  assert.ok(repeatedImport.rows.every((row) => row.note.includes('already imported')));
  assert.equal(providerCalls, 2);
  await assert.rejects(
    () => service.syncXenditSettlements({ ...request, to: '2026-02-02' }),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );
  assert.equal(providerCalls, 2);
});

test('Xendit settlement sync accepts at most 31 calendar days', () => {
  const valid = {
    from: '2026-02-01',
    to: '2026-03-03',
    idempotencyKey: '00000000-0000-4000-8000-000000000201'
  };
  assert.equal(requestSchemas.posXenditSettlementSync.validate(valid).error, undefined);
  assert.ok(requestSchemas.posXenditSettlementSync.validate({
    ...valid,
    to: '2026-03-04'
  }).error);
});

test('cash shift close stores expected drawer cash and signed variance', async () => {
  const shift = {
    id: 'shift-1',
    userId,
    status: 'open',
    openingFloat: '50.00',
    async update(values) { Object.assign(this, values); }
  };
  const models = {
    CashierShift: { async findByPk() { return shift; } },
    Sale: { async sum() { return '120.00'; } }
  };
  const service = createPosExtendedService({
    db: {
      transaction: fakeTransaction,
      async query() { return [{ total: '10.00' }]; }
    },
    models
  });
  const closed = await service.closeShift({
    id: shift.id,
    userId,
    requester: { id: userId, role: 'cashier' },
    countedCash: '150.00'
  });
  assert.equal(closed.status, 'closed');
  assert.equal(closed.expectedCash, '160.00');
  assert.equal(closed.cashDifference, '-10.00');
  assert.ok(closed.closedAt instanceof Date);
});

test('checkout prices a product offer, coupon and points atomically into the sale', async () => {
  const product = {
    id: productId,
    name: 'Coffee',
    sku: 'COF-1',
    salePrice: '100.00',
    costPrice: '50.00',
    active: true
  };
  const offer = {
    id: '00000000-0000-4000-8000-000000000030',
    productId,
    promotionType: 'fixed_price',
    value: '80.00',
    maxRedemptions: null,
    redemptionCount: 0,
    async increment(field, { by }) { this[field] += by; }
  };
  const coupon = {
    id: '00000000-0000-4000-8000-000000000031',
    promotionType: 'percent',
    productId: null,
    value: '10.00',
    minimumSubtotal: '0.00',
    maxRedemptions: null,
    redemptionCount: 0,
    async increment(field, { by }) { this[field] += by; }
  };
  const priceRule = {
    id: '00000000-0000-4000-8000-000000000032',
    productId,
    warehouseId: null,
    unitPrice: '90.00',
    effectiveFrom: '2026-01-01'
  };
  const customer = {
    id: userId,
    active: true,
    salesmanId: null,
    loyaltyPoints: 100,
    async update(values) { Object.assign(this, values); }
  };
  let created;
  const service = createSaleService({
    sequelizeClient: {
      async transaction(callback) {
        return callback({ LOCK: { UPDATE: 'UPDATE' } });
      }
    },
    productRepository: { async findByIds() { return [product]; } },
    saleRepository: {
      async findByIdempotencyKey() { return null; },
      async createWithOutbox(values) {
        created = values;
        return { ...values.sale, items: values.items };
      }
    },
    taxRateProvider: async () => ({ taxRate: '0' }),
    loyaltyPolicyProvider: async () => ({ ...defaultPosBusinessPolicy, currencyPerPoint: '2.00' }),
    inventory: {
      async reservePosSale() { return { warehouseId: 'warehouse-1', costByItemId: new Map() }; }
    },
    models: {
      CashierShift: { async findOne() { return null; } },
      Customer: { async findByPk() { return customer; } },
      LoyaltyTransaction: { async create(values) { return values; } },
      PosPromotion: {
        async findAll() { return [offer]; },
        async findOne() { return coupon; }
      },
      PosPriceRule: { async findAll() { return [priceRule]; } }
    }
  });
  const sale = await service.createSale({
    input: {
      items: [{ productId, quantity: 2 }],
      discount: { type: 'amount', value: '0' },
      amountPaid: '139.00',
      paymentMethod: 'cash',
      customerId: userId,
      couponCode: 'SAVE10',
      loyaltyPoints: 5,
      applyOffers: true
    },
    userId,
    requester: { id: userId, role: 'cashier' }
  });
  assert.equal(sale.subtotal, '180.00');
  assert.equal(sale.discountAmount, '46.00');
  assert.equal(sale.total, '134.00');
  assert.equal(created.items[0].unitPrice, '80.00');
  assert.equal(created.items[0].priceRuleId, priceRule.id);
  assert.equal(created.items[0].promotionId, offer.id);
  assert.equal(customer.loyaltyPoints, 95);
  assert.equal(coupon.redemptionCount, 1);
  assert.equal(offer.redemptionCount, 1);
});

test('checkout uses a scheduled channel price and a warehouse-specific rule takes precedence', async () => {
  const product = { id: productId, name: 'Coffee', sku: 'COF-1', salePrice: '100.00', costPrice: '50.00', active: true };
  let created;
  const service = createSaleService({
    sequelizeClient: { async transaction(callback) { return callback({ LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } }); } },
    productRepository: { async findByIds() { return [product]; } },
    saleRepository: {
      async findByIdempotencyKey() { return null; },
      async createWithOutbox(values) { created = values; return { ...values.sale, items: values.items }; }
    },
    taxRateProvider: async () => ({ taxRate: '0' }),
    inventory: { async reservePosSale() { return { warehouseId: '00000000-0000-4000-8000-000000000099', costByItemId: new Map() }; } },
    models: {
      CashierShift: { async findOne() { return null; } },
      Customer: { async findByPk() { return null; } },
      LoyaltyTransaction: { async create() {} },
      PosPromotion: { async findAll() { return []; }, async findOne() { return null; } },
      PosPriceRule: {
        async findAll() {
          return [
            { id: 'global-price', productId, warehouseId: null, unitPrice: '95.00', effectiveFrom: '2026-01-01' },
            { id: 'warehouse-price', productId, warehouseId: '00000000-0000-4000-8000-000000000099', unitPrice: '80.00', effectiveFrom: '2026-01-01' }
          ];
        }
      }
    }
  });
  const sale = await service.createSale({
    input: {
      items: [{ productId, quantity: 1 }],
      warehouseId: '00000000-0000-4000-8000-000000000099',
      channel: 'online',
      discount: { type: 'amount', value: '0' },
      amountPaid: '80.00',
      paymentMethod: 'cash'
    },
    userId
  });
  assert.equal(sale.total, '80.00');
  assert.equal(created.items[0].unitPrice, '80.00');
  assert.equal(created.items[0].priceRuleId, 'warehouse-price');
});

test('price rule creation rejects overlapping active windows for the same channel and branch', async () => {
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models: {
      Product: { async findByPk() { return { active: true }; } },
      InventoryWarehouse: { async findByPk() { return { active: true }; } },
      PosPriceRule: {
        async findAll() {
          return [{ effectiveFrom: '2026-01-01', effectiveTo: null }];
        }
      }
    }
  });
  await assert.rejects(() => service.createPriceRule({
    productId,
    warehouseId: '00000000-0000-4000-8000-000000000099',
    channel: 'online',
    unitPrice: '80.00',
    effectiveFrom: '2026-07-01',
    effectiveTo: null
  }, userId), { code: 'POS_PRICE_RULE_OVERLAP' });
});

test('cashier price quote selects the warehouse-specific rule over the global rule', async () => {
  const warehouseId = '00000000-0000-4000-8000-000000000099';
  const service = createPosExtendedService({
    models: {
      PosPriceRule: {
        async findAll({ where }) {
          assert.equal(where.channel, 'online');
          return [
            { id: 'global-price', productId, warehouseId: null, unitPrice: '95.00' },
            { id: 'warehouse-price', productId, warehouseId, unitPrice: '80.00' }
          ];
        }
      }
    }
  });
  assert.deepEqual(await service.quoteCurrentPrices({
    productIds: [productId],
    channel: 'online',
    warehouseId
  }), [{ productId, priceRuleId: 'warehouse-price', unitPrice: '80.00' }]);
});

test('POS loyalty business policy can be read and updated as a whole configuration', async () => {
  const policy = {
    ...defaultPosBusinessPolicy,
    async update(values) { Object.assign(this, values); }
  };
  const service = createPosExtendedService({
    models: { PosBusinessPolicy: { async findByPk(id) { assert.equal(id, 1); return policy; } } }
  });
  const updated = await service.updateBusinessPolicy({
    currencyPerPoint: '2.50',
    spendPerEarnedPoint: '5000.00',
    silverTierPoints: 500,
    goldTierPoints: 2500,
    platinumTierPoints: 10000
  }, userId);
  assert.equal(updated.currencyPerPoint, '2.50');
  assert.equal(updated.updatedBy, userId);
  assert.equal((await service.getBusinessPolicy()).goldTierPoints, 2500);
});

test('POS loyalty policy validation requires positive rates and increasing tier thresholds', () => {
  const valid = {
    currencyPerPoint: '1.00',
    spendPerEarnedPoint: '10000.00',
    silverTierPoints: 1000,
    goldTierPoints: 5000,
    platinumTierPoints: 20000
  };
  assert.equal(requestSchemas.posBusinessPolicyUpdate.validate(valid).error, undefined);
  assert.ok(requestSchemas.posBusinessPolicyUpdate.validate({
    ...valid,
    silverTierPoints: 5000,
    goldTierPoints: 5000
  }).error);
  assert.ok(requestSchemas.posBusinessPolicyUpdate.validate({
    ...valid,
    currencyPerPoint: '0'
  }).error);
});

test('price rule validation rejects invalid date windows', () => {
  const valid = {
    productId,
    channel: 'online',
    unitPrice: '90.00',
    effectiveFrom: '2026-05-01',
    effectiveTo: '2026-05-31'
  };
  assert.equal(requestSchemas.posPriceRuleCreate.validate(valid).error, undefined);
  assert.ok(requestSchemas.posPriceRuleCreate.validate({
    ...valid,
    effectiveFrom: '2026-06-01'
  }).error);
});
