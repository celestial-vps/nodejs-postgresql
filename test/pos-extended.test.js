import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Op } from 'sequelize';
import { createPosExtendedService } from '../src/services/pos-extended-service.js';
import { PosExtendedRepository } from '../src/repositories/pos-extended-repository.js';
import { createSaleService } from '../src/services/sale-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';
import { defaultPosBusinessPolicy } from '../src/services/pos-business-policy.js';
import { AppError } from '../src/utils/errors.js';

const userId = '00000000-0000-4000-8000-000000000001';
const productId = '00000000-0000-4000-8000-000000000002';

test('current cashier shift is queried for the signed-in user without loading warehouse data', async () => {
  const shift = { id: 'shift-1', userId, status: 'open' };
  let query;
  const service = createPosExtendedService({
    models: {
      CashierShift: {
        async findOne(options) {
          query = options;
          return shift;
        }
      }
    }
  });

  assert.equal(await service.getCurrentShift(userId), shift);
  assert.deepEqual(query, {
    where: { userId, status: 'open' },
    order: [['openedAt', 'DESC']]
  });
});

test('profitability analytics exposes net category margin, promotion, return and journal reconciliation reports', async (t) => {
  const queryCalls = [];
  const resultSets = [
    [{ branch_name: 'Main', category: 'Hardware', net_revenue: '90.00', cost_of_goods: '60.00', gross_profit: '30.00', units_sold: 2 }],
    [{ branch_name: 'Main', product_name: 'Hammer', sku: 'HAM-1', units_sold: 2, net_revenue: '90.00', cost_of_goods: '60.00', gross_profit: '30.00' }],
    [{ branch_name: 'Main', promotion_name: 'Weekend', transactions: 1, gross_revenue: '100.00', cost_of_goods: '60.00', gross_profit: '40.00' }],
    [{ branch_name: 'Main', reason: 'Damaged', category: 'Hardware', returns: 1, revenue_reversed: '20.00', cost_returned: '12.00', restocked_cost: '0.00' }],
    [{ category: 'Hardware', exchanges: 1, returned_revenue: '20.00', returned_cost: '12.00', replacement_revenue: '25.00', replacement_cost: '15.00' }],
    [{ shift_id: 'shift-1', user_id: userId, warehouse_id: null, opened_at: '2025-01-01T08:00:00Z', closed_at: '2025-01-01T17:00:00Z', completed_sales: 2, sales_total: '150.00', missing_journals: 1, unbalanced_journals: 0 }]
  ];
  const reports = ['getProfitabilityAnalyticsSaleItems', 'getProfitabilityAnalyticsSaleItems2', 'getProfitabilityAnalyticsSales',
    'getProfitabilityAnalyticsSaleReturns', 'getProfitabilityAnalyticsSaleExchanges', 'getProfitabilityAnalyticsCashierShifts'];
  reports.forEach((name, index) => t.mock.method(PosExtendedRepository.prototype, name, async (params) => {
    queryCalls.push(params);
    return resultSets[index];
  }));
  const service = createPosExtendedService({ db: { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } } });

  const result = await service.getProfitabilityAnalytics({
    from: '2025-01-01',
    to: '2025-01-02',
    warehouseId: '00000000-0000-4000-8000-000000000003'
  });

  assert.equal(queryCalls.length, 6);
  assert.deepEqual(queryCalls[0], {
    start: '2025-01-01T00:00:00.000Z',
    end: '2025-01-03T00:00:00.000Z',
    warehouseId: '00000000-0000-4000-8000-000000000003'
  });
  assert.deepEqual(result.grossMarginByCategory[0], {
    branchName: 'Main', category: 'Hardware', netRevenue: 90, costOfGoods: 60, grossProfit: 30, unitsSold: 2
  });
  assert.equal(result.grossMarginByProduct[0].productName, 'Hammer');
  assert.equal(result.promotionPerformance[0].grossProfit, 40);
  assert.equal(result.returnsByReason[0].restockedCost, 0);
  assert.equal(result.exchangePerformance[0].replacementRevenue, 25);
  assert.equal(result.shiftJournalReconciliation[0].missingJournals, 1);
});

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
    () => service.enqueueOfflineSale({
      ...request,
      idempotencyKey: 'offline-checkout-card',
      sale: { ...offlineSale(), paymentMethod: 'card' }
    }),
    { code: 'OFFLINE_CASH_ONLY' }
  );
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

test('legacy non-cash offline submissions are held for review instead of replayed', async () => {
  const submission = {
    id: 'offline-card',
    userId,
    idempotencyKey: 'offline-checkout-card',
    payload: { ...offlineSale(), paymentMethod: 'bank_transfer' },
    status: 'queued',
    attempts: 0,
    async update(values) { Object.assign(this, values); }
  };
  let saleCreated = false;
  const service = createPosExtendedService({
    db: { transaction: fakeTransaction },
    models: {
      PosOfflineSubmission: {
        async findByPk() { return submission; },
        async update(values) { Object.assign(submission, values); }
      }
    },
    saleCreator: async () => {
      saleCreated = true;
      return { id: 'sale-1', status: 'done' };
    }
  });

  const result = await service.syncOfflineSubmission({
    id: submission.id,
    userId,
    requester: { id: userId, role: 'cashier' }
  });

  assert.equal(saleCreated, false);
  assert.equal(result.status, 'needs_review');
  assert.equal(result.errorCode, 'OFFLINE_CASH_ONLY');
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
        if (reference === 'qris-ref') {
          return { id: 'sale-3', status: 'done', paymentMethod: 'qris', total: '30.00' };
        }
        if (reference === 'edc-ref') {
          return { id: 'sale-4', status: 'done', paymentMethod: 'edc', total: '40.00' };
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
      'missing-ref,cash,20.00,2026-12-01T10:02:00Z',
      'qris-ref,qris,30.00,2026-12-01T10:03:00Z',
      'edc-ref,edc,40.00,2026-12-01T10:04:00Z'
    ].join('\n')
  });
  assert.equal(batch.matchedCount, 3);
  assert.equal(batch.unmatchedCount, 2);
  assert.deepEqual(batch.rows.map((row) => row.status), ['matched', 'unmatched', 'unmatched', 'matched', 'matched']);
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

/** Shift cash totals come from the repository: cash sales and cash refunds of the shift. */
function stubShiftCashTotals(t, total) {
  for (const name of ['statementJsonbArrayElements', 'statementSaleReturns']) {
    t.mock.method(PosExtendedRepository.prototype, name, async () => [{ total }]);
  }
}

test('cash shift close stores expected drawer cash and signed variance', async (t) => {
  stubShiftCashTotals(t, '10.00');
  const shift = {
    id: 'shift-1',
    userId,
    status: 'open',
    openingFloat: '50.00',
    async update(values) { Object.assign(this, values); }
  };
  const models = {
    CashierShift: { async findByPk() { return shift; } },
    Sale: {
      async sum(field) {
        if (field === 'giftCardAmount' || field === 'storeCreditAmount') return '0.00';
        return '120.00';
      }
    }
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

test('cash shift close stores denomination breakdown and rejects a mismatched total', async (t) => {
  stubShiftCashTotals(t, '0.00');
  const shift = {
    id: 'shift-2',
    userId,
    status: 'open',
    openingFloat: '50.00',
    async update(values) { Object.assign(this, values); }
  };
  const models = {
    CashierShift: { async findByPk() { return shift; } },
    Sale: { async sum() { return '0.00'; } }
  };
  const service = createPosExtendedService({
    db: {
      transaction: fakeTransaction,
      async query() { return [{ total: '0.00' }]; }
    },
    models
  });
  const cashDenominations = [
    { denomination: 10000, count: 2 },
    { denomination: 5000, count: 1 }
  ];

  await assert.rejects(
    service.closeShift({
      id: shift.id,
      userId,
      requester: { id: userId, role: 'cashier' },
      countedCash: '250.00',
      cashDenominations
    }),
    { code: 'CASH_COUNT_MISMATCH' }
  );
  const closed = await service.closeShift({
    id: shift.id,
    userId,
    requester: { id: userId, role: 'cashier' },
    countedCash: '25000.00',
    cashDenominations
  });
  assert.deepEqual(closed.cashDenominations, cashDenominations);
});

test('shift close schema accepts unique supported denominations only', () => {
  const valid = requestSchemas.posShiftClose.validate({
    countedCash: '150.00',
    cashDenominations: [
      { denomination: 100000, count: 0 },
      { denomination: 50000, count: 3 }
    ]
  });
  assert.equal(valid.error, undefined);
  assert.ok(requestSchemas.posShiftClose.validate({
    countedCash: '150.00',
    cashDenominations: [
      { denomination: 10000, count: 1 },
      { denomination: 10000, count: 2 }
    ]
  }).error);
});

test('checkout stacks a fixed-price offer, coupon and points only when both promotions allow it', async () => {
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
    stackable: true,
    maxRedemptions: null,
    redemptionCount: 0,
    async increment(field, { by }) { this[field] += by; }
  };
  const coupon = {
    id: '00000000-0000-4000-8000-000000000031',
    promotionType: 'percent',
    productId: null,
    value: '10.00',
    stackable: true,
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
    merchandising: { async assertCheckoutProducts() { return new Map(); } },
    loyaltyPolicyProvider: async () => ({ ...defaultPosBusinessPolicy, currencyPerPoint: '2.00' }),
    loyaltyPoints: {
      async redeem({ customer: currentCustomer, points }) {
        await currentCustomer.update({ loyaltyPoints: Number(currentCustomer.loyaltyPoints) - points });
      }
    },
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

  offer.stackable = false;
  coupon.stackable = false;
  const exclusiveSale = await service.createSale({
    input: {
      items: [{ productId, quantity: 2 }],
      discount: { type: 'amount', value: '0' },
      amountPaid: '152.00',
      paymentMethod: 'cash',
      customerId: userId,
      couponCode: 'SAVE10',
      loyaltyPoints: 5,
      applyOffers: true
    },
    userId,
    requester: { id: userId, role: 'cashier' }
  });
  assert.equal(exclusiveSale.subtotal, '180.00');
  assert.equal(exclusiveSale.discountAmount, '30.00');
  assert.equal(exclusiveSale.total, '150.00');
  assert.equal(created.items[0].unitPrice, '80.00');
  assert.equal(created.items[0].promotionId, offer.id);
  assert.equal(coupon.redemptionCount, 1);
  assert.equal(offer.redemptionCount, 2);

  offer.value = '85.00';
  const bestCouponSale = await service.createSale({
    input: {
      items: [{ productId, quantity: 2 }],
      discount: { type: 'amount', value: '0' },
      amountPaid: '152.00',
      paymentMethod: 'cash',
      customerId: userId,
      couponCode: 'SAVE10',
      loyaltyPoints: 5,
      applyOffers: true
    },
    userId,
    requester: { id: userId, role: 'cashier' }
  });
  assert.equal(bestCouponSale.discountAmount, '28.00');
  assert.equal(bestCouponSale.total, '152.00');
  assert.equal(created.items[0].unitPrice, '90.00');
  assert.equal(created.items[0].promotionId, null);
  assert.equal(coupon.redemptionCount, 2);
  assert.equal(offer.redemptionCount, 2);
});

test('checkout applies a fixed discount for each complete bundle set', async () => {
  const secondProductId = '00000000-0000-4000-8000-000000000003';
  const products = [
    { id: productId, name: 'Coffee', sku: 'COF-1', salePrice: '100.00', costPrice: '50.00', active: true },
    { id: secondProductId, name: 'Tea', sku: 'TEA-1', salePrice: '50.00', costPrice: '25.00', active: true }
  ];
  const bundle = {
    id: '00000000-0000-4000-8000-000000000040',
    promotionType: 'bundle_amount',
    value: '15.00',
    productId: null,
    bundleItems: [{ productId, quantity: 1 }, { productId: secondProductId, quantity: 1 }],
    maxRedemptions: null,
    redemptionCount: 0,
    async increment(field, { by }) { this[field] += by; }
  };
  let created;
  const service = createSaleService({
    sequelizeClient: { async transaction(callback) { return callback({ LOCK: { UPDATE: 'UPDATE' } }); } },
    productRepository: { async findByIds() { return products; } },
    saleRepository: {
      async findByIdempotencyKey() { return null; },
      async createWithOutbox(values) {
        created = values;
        return { ...values.sale, items: values.items };
      }
    },
    taxRateProvider: async () => ({ taxRate: '0' }),
    merchandising: { async assertCheckoutProducts() { return new Map(); } },
    inventory: {
      async reservePosSale() { return { warehouseId: 'warehouse-1', costByItemId: new Map() }; }
    },
    models: {
      CashierShift: { async findOne() { return null; } },
      Customer: { async findByPk() { return null; } },
      LoyaltyTransaction: { async create(values) { return values; } },
      PosPromotion: { async findAll() { return [bundle]; }, async findOne() { return null; } },
      PosPriceRule: { async findAll() { return []; } }
    }
  });

  const sale = await service.createSale({
    input: {
      items: [{ productId, quantity: 2 }, { productId: secondProductId, quantity: 2 }],
      discount: { type: 'amount', value: '0' },
      amountPaid: '270.00',
      paymentMethod: 'cash',
      applyOffers: true
    },
    userId,
    requester: { id: userId, role: 'cashier' }
  });

  assert.equal(sale.subtotal, '300.00');
  assert.equal(sale.discountAmount, '30.00');
  assert.equal(sale.total, '270.00');
  assert.equal(created.sale.promotionId, bundle.id);
  assert.equal(bundle.redemptionCount, 1);
});

test('checkout redeems a gift card atomically with the remaining cash tender', async () => {
  const code = 'A'.repeat(40);
  const card = {
    id: '00000000-0000-4000-8000-000000000050',
    codeHash: createHash('sha256').update(code).digest('hex'),
    status: 'active',
    balance: '30.00',
    expiresAt: null,
    async update(values) { Object.assign(this, values); }
  };
  const product = {
    id: productId,
    name: 'Coffee',
    sku: 'COF-1',
    salePrice: '100.00',
    costPrice: '50.00',
    active: true
  };
  const transactions = [];
  let created;
  const service = createSaleService({
    sequelizeClient: { async transaction(callback) { return callback({ LOCK: { UPDATE: 'UPDATE' } }); } },
    productRepository: { async findByIds() { return [product]; } },
    saleRepository: {
      async findByIdempotencyKey() { return null; },
      async createWithOutbox(values) {
        created = values;
        return { ...values.sale, items: values.items };
      }
    },
    taxRateProvider: async () => ({ taxRate: '0' }),
    merchandising: { async assertCheckoutProducts() { return new Map(); } },
    inventory: {
      async reservePosSale() { return { warehouseId: 'warehouse-1', costByItemId: new Map() }; }
    },
    models: {
      CashierShift: { async findOne() { return null; } },
      Customer: { async findByPk() { return null; } },
      LoyaltyTransaction: { async create(values) { return values; } },
      PosPromotion: { async findAll() { return []; }, async findOne() { return null; } },
      PosPriceRule: { async findAll() { return []; } },
      PosGiftCard: {
        async findOne({ where }) {
          assert.equal(where.codeHash, card.codeHash);
          return card;
        }
      },
      PosGiftCardTransaction: {
        async create(values) { transactions.push(values); return values; }
      }
    }
  });

  const sale = await service.createSale({
    input: {
      items: [{ productId, quantity: 1 }],
      discount: { type: 'amount', value: '0' },
      amountPaid: '70.00',
      paymentMethod: 'cash',
      giftCardCode: code
    },
    userId,
    requester: { id: userId, role: 'cashier' }
  });

  assert.equal(sale.total, '100.00');
  assert.equal(sale.amountPaid, '100.00');
  assert.equal(created.sale.giftCardAmount, '30.00');
  assert.equal(created.sale.giftCardId, card.id);
  assert.equal(card.balance, '0.00');
  assert.equal(card.status, 'depleted');
  assert.equal(transactions[0].transactionType, 'redeem');
  assert.equal(transactions[0].amount, '30.00');
  assert.equal(transactions[0].balanceAfter, '0.00');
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
    merchandising: { async assertCheckoutProducts() { return new Map(); } },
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
      channel: 'in_store',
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
  }), [{ productId, priceRuleId: 'warehouse-price', unitPrice: '80.00', minimumQuantity: 1 }]);
});

test('customer contract price takes precedence and returns its minimum quantity', async () => {
  const warehouseId = '00000000-0000-4000-8000-000000000099';
  const customerId = '00000000-0000-4000-8000-000000000098';
  const service = createPosExtendedService({
    models: {
      PosPriceRule: {
        async findAll({ where }) {
          assert.ok(where[Op.or].some((condition) => condition.customerId === customerId));
          return [
            { id: 'warehouse-price', productId, warehouseId, customerId: null, unitPrice: '95.00', effectiveFrom: '2026-01-01' },
            { id: 'customer-price', productId, warehouseId: null, customerId, unitPrice: '80.00', minimumQuantity: 12, effectiveFrom: '2026-01-01' },
            { id: 'customer-warehouse-price', productId, warehouseId, customerId, unitPrice: '75.00', minimumQuantity: 20, effectiveFrom: '2026-01-01' }
          ];
        }
      }
    }
  });
  assert.deepEqual(await service.quoteCurrentPrices({
    productIds: [productId],
    customerId,
    channel: 'in_store',
    warehouseId
  }), [{
    productId,
    priceRuleId: 'customer-warehouse-price',
    unitPrice: '75.00',
    minimumQuantity: 20
  }]);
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

test('price simulation warns below the configured margin without persisting a price', async () => {
  let costPrice = '80.00';
  const service = createPosExtendedService({
    models: {
      Product: {
        async findByPk(id) {
          assert.equal(id, productId);
          return { id, active: true, salePrice: '100.00', costPrice };
        }
      },
      PosBusinessPolicy: {
        async findByPk() { return { minimumMarginPercent: '15.00' }; }
      }
    }
  });
  const simulation = await service.simulatePriceChange({ productId, unitPrice: '90.00' });
  assert.deepEqual(simulation, {
    productId,
    currentPrice: '100.00',
    proposedPrice: '90.00',
    costPrice: '80.00',
    grossProfit: '10.00',
    currentMarginPercent: 20,
    proposedMarginPercent: 11.11,
    minimumMarginPercent: 15,
    belowMinimumMargin: true
  });

  costPrice = '170002.00';
  const roundingEdge = await service.simulatePriceChange({ productId, unitPrice: '200000.00' });
  assert.equal(roundingEdge.proposedMarginPercent, 15);
  assert.equal(roundingEdge.belowMinimumMargin, true);
});

test('price simulation estimates volume, revenue, and gross profit from explicit elasticity assumptions', async () => {
  const service = createPosExtendedService({
    models: {
      Product: { async findByPk(id) { return { id, active: true, salePrice: '100.00', costPrice: '80.00' }; } },
      PosBusinessPolicy: { async findByPk() { return { minimumMarginPercent: '0' }; } }
    }
  });
  const result = await service.simulatePriceChange({
    productId,
    unitPrice: '90.00',
    expectedMonthlyUnits: 100,
    priceElasticity: -1
  });

  assert.equal(result.currentScenario.expectedMonthlyUnits, 100);
  assert.equal(result.proposedScenario.expectedMonthlyUnits, 111.11);
  assert.equal(result.currentScenario.revenue, '10000.00');
  assert.equal(result.proposedScenario.revenue, '10000.00');
  assert.equal(result.currentScenario.grossProfit, '2000.00');
  assert.equal(result.proposedScenario.grossProfit, '1111.11');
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

test('price rule validation accepts customer contracts and positive minimum quantities', () => {
  const valid = {
    productId,
    customerId: userId,
    channel: 'in_store',
    unitPrice: '90.00',
    minimumQuantity: 12,
    effectiveFrom: '2026-05-01'
  };
  assert.equal(requestSchemas.posPriceRuleCreate.validate(valid).error, undefined);
  assert.equal(requestSchemas.posPriceRuleCreate.validate({
    ...valid,
    minimumQuantity: 0
  }).error?.details[0].path[0], 'minimumQuantity');
});

test('new promotions default to exclusive stacking', () => {
  const result = requestSchemas.posPromotionCreate.validate({
    name: 'Weekend coupon',
    promotionType: 'amount',
    value: '1000',
    startsAt: '2026-12-01T00:00:00.000Z',
    endsAt: '2026-12-31T23:59:59.000Z'
  });

  assert.equal(result.error, undefined);
  assert.equal(result.value.stackable, false);
});

test('bundle promotions require a product composition and cannot stack or use a coupon code', () => {
  const base = {
    name: 'Coffee and tea bundle',
    promotionType: 'bundle_amount',
    value: '1500',
    bundleItems: [{ productId, quantity: 2 }, {
      productId: '00000000-0000-4000-8000-000000000003',
      quantity: 1
    }],
    startsAt: '2026-12-01T00:00:00.000Z',
    endsAt: '2026-12-31T23:59:59.000Z'
  };

  assert.equal(requestSchemas.posPromotionCreate.validate(base).error, undefined);
  assert.ok(requestSchemas.posPromotionCreate.validate({ ...base, stackable: true }).error);
  assert.ok(requestSchemas.posPromotionCreate.validate({ ...base, code: 'BUNDLE' }).error);
  assert.ok(requestSchemas.posPromotionCreate.validate({ ...base, bundleItems: [] }).error);
});

test('gift-card checkout supports split tender but rejects asynchronous or offline tenders', () => {
  const base = {
    items: [{ productId, quantity: 1 }],
    discount: { type: 'amount', value: '0' },
    amountPaid: '50.00',
    paymentMethod: 'cash',
    giftCardCode: 'A'.repeat(40)
  };
  assert.equal(requestSchemas.saleCreate.validate(base).error, undefined);
  assert.ok(requestSchemas.saleCreate.validate({
    ...base,
    paymentMethod: 'bank_transfer'
  }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    ...base,
    channel: 'online'
  }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    ...base,
    giftCardCode: undefined,
    paymentMethod: 'gift_card',
    amountPaid: '0'
  }).error);
  assert.equal(requestSchemas.saleCreate.validate({
    ...base,
    paymentMethod: 'gift_card',
    amountPaid: '0'
  }).error, undefined);
});

test('QRIS and EDC gift-card issuance requires explicit payment confirmation', () => {
  const base = { amount: '10000', paymentMethod: 'qris' };
  assert.ok(requestSchemas.posGiftCardCreate.validate(base).error);
  assert.equal(requestSchemas.posGiftCardCreate.validate({
    ...base,
    paymentConfirmed: true
  }).error, undefined);
  assert.equal(requestSchemas.posGiftCardCreate.validate({
    amount: '10000',
    paymentMethod: 'cash'
  }).error, undefined);
});
