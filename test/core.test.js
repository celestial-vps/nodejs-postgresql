import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://pos:pos@127.0.0.1:5432/pos_test';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.KAFKA_BROKERS = '127.0.0.1:9092';
process.env.JWT_ACCESS_SECRET = 'test-secret-that-is-long-enough-for-jwt-signing';
process.env.MFA_ENCRYPTION_KEY = Buffer.from('test-mfa-encryption-key-32bytes!').toString('base64');
process.env.PAYMENT_PROVIDER = 'mock';
process.env.XENDIT_CALLBACK_TOKEN = 'test-xendit-callback-token-with-enough-length';

const { calculateSale } = await import('../src/utils/money.js');
const { AppError } = await import('../src/utils/errors.js');
const { Op } = await import('sequelize');
const { createSaleService } = await import('../src/services/sale-service.js');
const { createPaymentService } = await import('../src/services/payment-service.js');
const { productDto } = await import('../src/dto/product-dto.js');
const { authorize } = await import('../src/middleware/auth.js');
const { validate } = await import('../src/middleware/validate.js');
const { createApp } = await import('../src/app.js');
const { redis } = await import('../src/config/redis.js');
const { UserRepository } = await import('../src/repositories/user-repository.js');
const { MfaRecoveryCodeRepository } = await import('../src/repositories/mfa-recovery-code-repository.js');
const { UserRoleRepository } = await import('../src/repositories/user-role-repository.js');
const { StoreBranch, User, InventoryApproval, InventoryLot, InventoryStocktake } = await import('../src/config/models.js');
const { sequelize } = await import('../src/config/database.js');
const { BranchRepository } = await import('../src/repositories/branch-repository.js');
const { config } = await import('../src/config/env.js');
const {
  createSalesman,
  createUser,
  listSalesmen
} = await import('../src/services/user-service.js');
const { completeMfaLogin, login, refresh } = await import('../src/services/auth-service.js');
const { encryptMfaSecret } = await import('../src/services/mfa-secret-crypto.js');
const { hashMfaRecoveryCode } = await import('../src/services/mfa-recovery-codes.js');
const Joi = (await import('joi')).default;
const { requestSchemas } = await import('../src/dto/request-schemas.js');
const { saleItemCreateMapper, saleReceiptMapper } = await import('../src/mappers/sale-mapper.js');
const { createProductService } = await import('../src/services/product-service.js');
const { createInventoryService } = await import('../src/services/inventory-service.js');
const { createInventoryApprovalService } = await import('../src/services/inventory-approval-service.js');
const { createSalesReturnService } = await import('../src/services/sales-return-service.js');
const { getVerifiedImageExtension } = await import('../src/utils/image-validation.js');
const { createEmailWorker, receiptEmailContent } = await import('../src/services/email-service.js');
const { createNotificationWorker, sendWhatsAppTemplate } = await import('../src/services/notification-service.js');
const { createXenditPaymentGateway } = await import('../src/services/payment-gateway.js');
const { createDailyReportJob, dailyReportEmailContent } = await import('../src/services/daily-report-cron.js');
const { getDateInTimeZone, localMidnightToUtc } = await import('../src/utils/time-zone.js');
const { verifyXenditCallback } = await import('../src/middleware/xendit-webhook-auth.js');
const { createAuditTrailMiddleware } = await import('../src/middleware/audit-trail.js');
const { createErpService } = await import('../src/services/erp-service.js');
const { erpService } = await import('../src/services/erp-service.js');
const { listPurchases } = await import('../src/controllers/erp-controller.js');
const { createAccountingService } = await import('../src/services/accounting-service.js');
const {
  AccountingAccount, AccountingJournal, AccountingJournalLine, AccountingPeriod, AccountingSetting,
  Customer, CustomerStoreCreditTransaction, InventoryBalance, InventoryEvent, InventoryLocation, LoyaltyTransaction, PosGiftCard, PosGiftCardTransaction,
  Sale, SaleReturn, SaleReturnLine
} = await import('../src/config/models.js');

const saleInput = (quantity = 1) => ({
  items: [{ productId: '00000000-0000-4000-8000-000000000001', quantity }],
  discount: { type: 'percent', value: '5' },
  taxRate: '10',
  amountPaid: '12000'
});

function stubBranchAssignment(context) {
  context.mock.method(sequelize, 'transaction', async (callback) => callback({}));
  context.mock.method(StoreBranch, 'findOne', async () => ({ id: '550e8400-e29b-41d4-a716-446655440031' }));
  context.mock.method(BranchRepository.prototype, 'findActiveByIds', async (ids) =>
    ids.map((id) => ({ id }))
  );
}

test('user creation uses the configured default role when role is omitted', async (t) => {
  const defaultRole = { id: config.DEFAULT_ROLE_ID, code: 'cashier', active: true };
  let createdUser;
  stubBranchAssignment(t);
  t.mock.method(UserRepository.prototype, 'findByEmail', async () => null);
  t.mock.method(UserRepository.prototype, 'create', async (values) => {
    createdUser = {
      ...values,
      id: '550e8400-e29b-41d4-a716-446655440032',
      async setBranches(branches) {
        this.branches = branches;
      }
    };
    return createdUser;
  });
  t.mock.method(UserRepository.prototype, 'findById', async () => createdUser);
  t.mock.method(UserRoleRepository.prototype, 'findById', async (id) => {
    assert.equal(id, config.DEFAULT_ROLE_ID);
    return defaultRole;
  });

  const user = await createUser({
    name: 'Cashier',
    email: 'cashier@example.com',
    password: 'a-secure-password',
    active: true
  });

  assert.equal(requestSchemas.userRegister.validate({
    name: 'Cashier',
    email: 'cashier@example.com',
    password: 'a-secure-password'
  }).error, undefined);
  assert.ok(requestSchemas.userRegister.validate({
    name: 'Cashier',
    email: 'cashier@example.com',
    password: 'a-secure-password',
    role: 'admin'
  }).error);
  assert.equal(user.role, defaultRole.code);
  assert.equal(user.roleId, config.DEFAULT_ROLE_ID);
  assert.equal(createdUser.roleId, config.DEFAULT_ROLE_ID);
});

test('custom role codes can be created, assigned to users, updated, and queried', () => {
  const role = { code: 'warehouse_manager', name: 'Warehouse Manager', active: true };
  assert.equal(requestSchemas.userRoleCreate.validate(role).error, undefined);
  assert.equal(requestSchemas.userCreate.validate({
    name: 'Warehouse Manager',
    email: 'warehouse@example.com',
    password: 'a-secure-password',
    role: role.code
  }).error, undefined);
  assert.equal(requestSchemas.userUpdate.validate({ role: role.code }).error, undefined);
  assert.equal(requestSchemas.userList.validate({ role: role.code }).error, undefined);
  assert.ok(requestSchemas.userCreate.validate({
    name: 'Invalid Role',
    email: 'invalid@example.com',
    password: 'a-secure-password',
    role: 'warehouse manager'
  }).error);
});

test('admin access reset requires a strong password and explicit restore flag', () => {
  const valid = requestSchemas.userResetAccess.validate({
    password: 'a-secure-password',
    restoreAccount: true
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.restoreAccount, true);
  assert.ok(requestSchemas.userResetAccess.validate({ password: 'short' }).error);
  assert.ok(requestSchemas.userResetAccess.validate({
    password: 'a-secure-password',
    restoreAccount: 'yes'
  }).error);
});

test('salesman creation fixes its role and salesman listing is role-scoped', async (context) => {
  let createdValues;
  let createdUser;
  let listedFilters;
  stubBranchAssignment(context);
  context.mock.method(UserRepository.prototype, 'findByEmail', async () => null);
  context.mock.method(UserRepository.prototype, 'create', async (values) => {
    createdValues = values;
    createdUser = {
      ...values,
      id: '550e8400-e29b-41d4-a716-446655440033',
      async setBranches(branches) {
        this.branches = branches;
      }
    };
    return createdUser;
  });
  context.mock.method(UserRepository.prototype, 'findById', async () => createdUser);
  context.mock.method(UserRepository.prototype, 'list', async (filters) => {
    listedFilters = filters;
    return [];
  });
  context.mock.method(UserRoleRepository.prototype, 'findActiveByCode', async (code) => ({
    id: '550e8400-e29b-41d4-a716-446655440030',
    code,
    active: true
  }));

  const created = await createSalesman({
    name: 'Sari Sales',
    email: 'sari.sales@example.com',
    password: 'a-secure-password',
    active: true
  });
  await listSalesmen();

  assert.equal(created.role, 'salesman');
  assert.equal(createdValues.role, 'salesman');
  assert.equal(listedFilters.role, 'salesman');
  assert.equal(requestSchemas.salesmanCreate.validate({
    name: 'Sari Sales',
    email: 'sari.sales@example.com',
    password: 'a-secure-password'
  }).error, undefined);
  assert.equal(requestSchemas.salesmanCreate.validate({
    name: 'Sari Sales',
    email: 'sari.sales@example.com',
    password: 'a-secure-password',
    role: 'salesman'
  }).error, undefined);
  assert.ok(requestSchemas.salesmanCreate.validate({
    name: 'Admin',
    email: 'admin@example.com',
    password: 'a-secure-password',
    role: 'admin'
  }).error);
});

test('calculates subtotal, percentage discount, tax, and change with cents precision', () => {
  const result = calculateSale({
    items: [{ salePrice: '10000.00', quantity: 1 }],
    discount: { type: 'percent', value: '5' },
    taxRate: '10',
    amountPaid: '12000'
  });
  assert.deepEqual(result, {
    subtotal: '10000.00',
    discountAmount: '500.00',
    taxAmount: '950.00',
    total: '10450.00',
    amountPaid: '12000.00',
    changeDue: '1550.00'
  });
});

test('calculates an online sale as unpaid until its payment is confirmed', () => {
  const result = calculateSale({
    items: [{ salePrice: '10000.00', quantity: 1 }],
    discount: { type: 'amount', value: '0' },
    taxRate: '0',
    amountPaid: '0',
    allowUnpaid: true
  });
  assert.equal(result.amountPaid, '0.00');
  assert.equal(result.changeDue, '0.00');
});

test('rejects invalid quantities, excessive discounts, and insufficient payment', () => {
  assert.throws(() => calculateSale({
    items: [{ salePrice: '100.00', quantity: 0 }],
    discount: { type: 'amount', value: '0' },
    taxRate: '0',
    amountPaid: '100'
  }), /quantity/);
  assert.throws(() => calculateSale({
    items: [{ salePrice: '100.00', quantity: 1 }],
    discount: { type: 'amount', value: '100.01' },
    taxRate: '0',
    amountPaid: '1'
  }), /Discount/);
  assert.throws(() => calculateSale({
    items: [{ salePrice: '100.00', quantity: 1 }],
    discount: { type: 'amount', value: '0' },
    taxRate: '0',
    amountPaid: '99.99'
  }), /less than total/);
});

test('request validation returns a client error for invalid input', async () => {
  const middleware = validate(Joi.object({ quantity: Joi.number().integer().positive().required() }));
  const next = mock.fn();
  await middleware({ body: { quantity: -1 } }, {}, next);
  assert.equal(next.mock.calls[0].arguments[0].status, 400);
});

test('audit trail records write metadata without persisting secret values', async () => {
  const entries = [];
  let finish;
  const middleware = createAuditTrailMiddleware({
    auditRepository: { async create(entry) { entries.push(entry); } },
    log: { error() { assert.fail('audit persistence should succeed'); } }
  });
  const request = {
    method: 'POST',
    path: '/api/v1/users',
    user: { id: 'user-1', role: 'admin' },
    body: { name: 'Cashier', email: 'cashier@example.com', password: 'never-store-this' },
    ip: '127.0.0.1',
    id: 'request-1',
    get: (header) => header === 'user-agent' ? 'test-agent' : undefined
  };
  const response = {
    statusCode: 201,
    locals: {},
    on(event, callback) {
      if (event === 'finish') finish = callback;
    },
    json() {
      return this;
    }
  };
  const next = mock.fn();
  middleware(request, response, next);
  response.json({ data: { id: 'new-user-id' } });
  finish();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(next.mock.callCount(), 1);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].action, 'user.create');
  assert.equal(entries[0].resourceId, 'new-user-id');
  assert.deepEqual(entries[0].changedFields, ['name', 'email']);
  assert.equal(JSON.stringify(entries[0]).includes('never-store-this'), false);
  assert.equal(entries[0].outcome, 'success');
});

test('audit log query validation enforces pagination and date range', () => {
  assert.equal(requestSchemas.auditLogList.validate({
    page: '1',
    limit: '25',
    outcome: 'failure'
  }).error, undefined);
  assert.ok(requestSchemas.auditLogList.validate({
    from: '2026-11-25T10:00:00Z',
    to: '2026-11-25T09:00:00Z'
  }).error);
});

test('Joi validation trims, converts query values, and rejects unknown properties', () => {
  const schema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    search: Joi.string().trim().optional()
  });
  const valid = schema.validate({ page: '2', search: '  coffee  ' }, { abortEarly: false, convert: true });
  assert.equal(valid.error, undefined);
  assert.deepEqual(valid.value, { page: 2, search: 'coffee' });
  assert.ok(schema.validate({ unexpected: 'field' }).error);
});

test('customer and vendor phone fields require valid international phone numbers', () => {
  const salesmanId = '00000000-0000-4000-8000-000000000001';
  const customer = {
    name: 'Customer',
    phone: '+6281234567890',
    salesmanId
  };
  assert.equal(requestSchemas.customerCreate.validate(customer).error, undefined);
  assert.ok(requestSchemas.customerCreate.validate({
    ...customer,
    phone: 'call me'
  }).error);
  assert.ok(requestSchemas.customerCreate.validate({
    ...customer,
    phone: '081234567890'
  }).error);
  assert.equal(requestSchemas.vendorCreate.validate({
    name: 'Vendor',
    phone: '+6281234567890'
  }).error, undefined);
  assert.equal(requestSchemas.vendorCreate.validate({
    name: 'Vendor',
    phone: null
  }).error, undefined);
  assert.ok(requestSchemas.vendorCreate.validate({
    name: 'Vendor',
    phone: 'not a phone number'
  }).error);
});

test('Joi sale DTO rejects duplicate products and invalid money values', () => {
  const productId = '00000000-0000-4000-8000-000000000001';
  const valid = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: '2' }],
    warehouseId: '00000000-0000-4000-8000-000000000002',
    taxRate: 10,
    amountPaid: 250
  }, { abortEarly: false, convert: true });
  assert.equal(valid.error, undefined);
  assert.deepEqual(valid.value.items, [{ productId, quantity: 2 }]);
  assert.equal(valid.value.warehouseId, '00000000-0000-4000-8000-000000000002');
  assert.deepEqual(valid.value.discount, { type: 'amount', value: '0' });
  assert.equal(valid.value.whatsappOptIn, false);
  const checkoutDetails = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1, note: 'Gift wrap' }],
    amountPaid: '100',
    giftReceipt: true,
    businessInvoice: {
      companyName: 'Example Ltd',
      taxId: 'TAX-123',
      billingAddress: '1 Example Street'
    }
  }, { abortEarly: false, convert: true });
  assert.equal(checkoutDetails.error, undefined);
  assert.equal(checkoutDetails.value.items[0].note, 'Gift wrap');
  assert.equal(checkoutDetails.value.giftReceipt, true);
  assert.equal(checkoutDetails.value.businessInvoice.companyName, 'Example Ltd');
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    amountPaid: '100',
    businessInvoice: { companyName: 'Example Ltd' }
  }).error);
  for (const paymentMethod of ['cash', 'qris', 'edc']) {
    assert.equal(requestSchemas.saleCreate.validate({
      items: [{ productId, quantity: 1 }],
      amountPaid: '1.00',
      paymentMethod
    }).error, undefined);
  }
  const storeCreditSale = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    customerId: '00000000-0000-4000-8000-000000000002',
    paymentMethod: 'store_credit',
    amountPaid: '0'
  });
  assert.equal(storeCreditSale.error, undefined);
  assert.equal(storeCreditSale.value.storeCreditAmount, '0');
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    channel: 'online',
    customerId: '00000000-0000-4000-8000-000000000002',
    paymentMethod: 'store_credit',
    amountPaid: '0'
  }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    warehouseId: 'not-a-uuid',
    amountPaid: 100
  }).error);

  const duplicate = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }, { productId, quantity: 2 }],
    taxRate: 10,
    amountPaid: 100
  });
  assert.ok(duplicate.error);

  const invalidMoney = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 101,
    amountPaid: 'not-money'
  });
  assert.ok(invalidMoney.error);

  const withCustomerEmail = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 0,
    amountPaid: 100,
    customerEmail: ' Customer@Example.com '
  }, { abortEarly: false, convert: true });
  assert.equal(withCustomerEmail.error, undefined);
  assert.equal(withCustomerEmail.value.customerEmail, 'customer@example.com');
  const withWhatsAppOptIn = requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 0,
    amountPaid: 100,
    customerPhone: '+6281234567890',
    whatsappOptIn: true
  });
  assert.equal(withWhatsAppOptIn.error, undefined);
  assert.equal(withWhatsAppOptIn.value.whatsappOptIn, true);
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 0,
    amountPaid: 100,
    customerEmail: 'not-an-email'
  }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 0,
    amountPaid: 100,
    customerPhone: '081234567890'
  }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    items: [{ productId, quantity: 1 }],
    taxRate: 0,
    amountPaid: 100,
    whatsappOptIn: true
  }).error);
});

test('online checkout requires an unpaid invoice, online method and pickup or delivery', () => {
  const productId = '00000000-0000-4000-8000-000000000001';
  const base = {
    items: [{ productId, quantity: 1 }],
    channel: 'online',
    paymentMethod: 'bank_transfer',
    fulfillment: { type: 'pickup', pickupLocation: 'Cabang Utama' }
  };
  const valid = requestSchemas.saleCreate.validate(base, { abortEarly: false });
  assert.equal(valid.error, undefined);
  assert.equal(Object.hasOwn(valid.value, 'amountPaid'), false);
  assert.ok(requestSchemas.saleCreate.validate({ ...base, amountPaid: '10000' }).error);
  assert.ok(requestSchemas.saleCreate.validate({ ...base, paymentMethod: 'cash' }).error);
  assert.ok(requestSchemas.saleCreate.validate({ ...base, paymentMethod: 'qris' }).error);
  assert.ok(requestSchemas.saleCreate.validate({ ...base, paymentMethod: 'edc' }).error);
  assert.ok(requestSchemas.saleCreate.validate({
    ...base,
    fulfillment: { type: 'counter' }
  }).error);
});

test('QRIS and EDC checkout require exact payment amounts', async () => {
  const fixture = saleServiceFixture({
    models: { PosPriceRule: { async findAll() { return []; } } }
  });
  await assert.rejects(() => fixture.service.createSale({
    input: { ...saleInput(), paymentMethod: 'qris', amountPaid: '10451' },
    userId: randomUUID()
  }), { code: 'EXACT_PAYMENT_AMOUNT_REQUIRED' });
  assert.equal(fixture.getSaved(), undefined);

  const sale = await fixture.service.createSale({
    input: { ...saleInput(), paymentMethod: 'edc', amountPaid: '10450' },
    userId: randomUUID()
  });
  assert.equal(sale.total, '10450.00');
  assert.equal(sale.changeDue, '0.00');
});

test('checkout rejects a B2B order below its active customer minimum quantity', async () => {
  const customerId = randomUUID();
  const fixture = saleServiceFixture({
    models: {
      CashierShift: { async findOne() { return null; } },
      Customer: { async findByPk() { return { id: customerId, active: true, loyaltyPoints: 0 }; } },
      LoyaltyTransaction: { async create() {} },
      PosPromotion: { async findAll() { return []; }, async findOne() { return null; } },
      PosPriceRule: {
        async findAll({ where }) {
          assert.equal(where[Op.or].some((condition) => condition.customerId === customerId), true);
          return [{
            id: 'customer-price',
            productId: '00000000-0000-4000-8000-000000000001',
            customerId,
            warehouseId: null,
            unitPrice: '10000.00',
            minimumQuantity: 5
          }];
        }
      }
    }
  });
  await assert.rejects(() => fixture.service.createSale({
    input: { ...saleInput(), customerId },
    userId: randomUUID()
  }), { code: 'MINIMUM_ORDER_QUANTITY_NOT_MET' });
  assert.equal(fixture.getSaved(), undefined);
});

test('product listing accepts an optional POS warehouse filter', () => {
  const valid = requestSchemas.productList.validate({
    page: 1,
    limit: 30,
    warehouseId: '00000000-0000-4000-8000-000000000002'
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.warehouseId, '00000000-0000-4000-8000-000000000002');
  assert.ok(requestSchemas.productList.validate({ warehouseId: 'invalid' }).error);
});

test('inventory reorder alerts are paginated and calculate suggested quantities', async () => {
  let queryOptions;
  let queryText;
  const service = createInventoryService({
    db: {
      query: async (sql, options) => {
        queryText = sql;
        queryOptions = options;
        return [{
          itemType: 'product',
          itemId: '00000000-0000-4000-8000-000000000001',
          sku: 'SKU-1',
          name: 'Coffee',
          unit: 'pcs',
          available: '2.000',
          reorderPoint: '5.000',
          suggestedQuantity: '3.000',
          totalCount: 21
        }];
      }
    }
  });

  const result = await service.listReorderAlerts({
    page: 2,
    limit: 20,
    search: 'coffee',
    warehouseId: '00000000-0000-4000-8000-000000000002'
  });

  assert.equal(queryOptions.replacements.offset, 20);
  assert.equal(queryOptions.replacements.warehouseId, '00000000-0000-4000-8000-000000000002');
  assert.equal(queryOptions.replacements.search, '%coffee%');
  assert.equal(result.data[0].suggestedQuantity, 3);
  assert.equal(result.pagination.total, 21);
  assert.match(queryText, /inventory_reorder_settings/);
  assert.match(queryText, /reorder_quantity/);

  await service.listReorderAlerts({ page: 1, limit: 20 });
  assert.doesNotMatch(queryText, /rs\./);
});

test('historical inventory report is paginated, warehouse-scoped, and includes turnover and aging', async () => {
  let queryText;
  let queryOptions;
  const service = createInventoryService({
    db: {
      async query(sql, options) {
        queryText = sql;
        queryOptions = options;
        return [{
          totalItems: 1,
          totalValue: '250.00',
          totalCostOfGoodsSold: '100.00',
          summaryAverageInventoryValue: '200.00',
          deadStockValue: '0.00',
          deadStockItems: 0,
          itemType: 'product',
          itemId: '00000000-0000-4000-8000-000000000001',
          itemName: 'Coffee',
          sku: 'COFFEE-1',
          unit: 'pcs',
          warehouseId: '00000000-0000-4000-8000-000000000002',
          warehouseName: 'Main',
          locationId: '00000000-0000-4000-8000-000000000003',
          locationName: 'A-1',
          openingQuantity: '3.000',
          openingValue: '150.00',
          closingQuantity: '5.000',
          closingValue: '250.00',
          costOfGoodsSold: '100.00',
          averageInventoryValue: '200.00',
          turnoverRatio: '0.50',
          daysSinceLastMovement: 2,
          lastMovementAt: '2026-02-26T00:00:00.000Z',
          age0To30Quantity: '2.000',
          age31To90Quantity: '3.000',
          ageOver90Quantity: '0',
          untrackedAgeQuantity: '0',
          isDeadStock: false
        }];
      }
    }
  });

  const result = await service.reportInventory({
    from: '2026-02-01',
    to: '2026-02-28',
    page: 2,
    limit: 10,
    search: 'Coffee',
    warehouseId: '00000000-0000-4000-8000-000000000002',
    deadStockDays: 60
  });

  assert.equal(queryOptions.replacements.offset, 10);
  assert.equal(queryOptions.replacements.deadStockDays, 60);
  assert.equal(queryOptions.replacements.warehouseId, '00000000-0000-4000-8000-000000000002');
  assert.equal(queryOptions.replacements.search, '%Coffee%');
  assert.equal(result.summary.turnoverRatio, '0.50');
  assert.equal(result.data[0].age31To90Quantity, '3.000');
  assert.equal(result.pagination.total, 1);
  assert.match(queryText, /inventory_movements/);
  assert.match(queryText, /inventory_lots/);
  assert.match(queryText, /cost_of_goods_sold/);
  assert.match(queryText, /isDeadStock/);
});

test('inventory operations metrics return bounded monitoring counters', async (t) => {
  const approvals = t.mock.method(InventoryApproval, 'count', async () => 2);
  t.mock.method(InventoryStocktake, 'count', async () => 1);
  let lotCounts = 0;
  t.mock.method(InventoryLot, 'count', async () => (lotCounts++ === 0 ? 3 : 4));
  t.mock.method(InventoryBalance, 'findOne', async () => ({ inventoryValue: '1250.50' }));
  const service = createInventoryService({
    db: { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } }
  });

  const metrics = await service.getOperationsMetrics();

  assert.equal(metrics.pendingApprovals, 2);
  assert.equal(metrics.draftStocktakes, 1);
  assert.equal(metrics.expiredLots, 3);
  assert.equal(metrics.expiringLots, 4);
  assert.equal(metrics.inventoryValue, '1250.50');
  assert.deepEqual(approvals.mock.calls[0].arguments[0].where, { status: 'pending' });
});

test('warehouse reorder settings require target quantity at or above the reorder point', () => {
  const valid = requestSchemas.inventoryReorderSetting.validate({
    warehouseId: '00000000-0000-4000-8000-000000000002',
    itemType: 'product',
    itemId: '00000000-0000-4000-8000-000000000001',
    reorderPoint: 5,
    reorderQuantity: 10
  });
  assert.equal(valid.error, undefined);
  assert.ok(requestSchemas.inventoryReorderSetting.validate({
    warehouseId: '00000000-0000-4000-8000-000000000002',
    itemType: 'product',
    itemId: '00000000-0000-4000-8000-000000000001',
    reorderPoint: 10,
    reorderQuantity: 5
  }).error);
});

test('sales returns reject quantities already returned or above the sold quantity', async (context) => {
  const saleItem = {
    id: 'sale-item-1',
    productId: '00000000-0000-4000-8000-000000000001',
    productName: 'Coffee',
    quantity: 2,
    lineTotal: '20.00',
    costPrice: '5.00'
  };
  context.mock.method(Sale, 'findByPk', async () => ({
    id: 'sale-1',
    status: 'done',
    items: [saleItem],
    subtotal: '20.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    paymentMethod: 'cash'
  }));
  context.mock.method(SaleReturnLine, 'findAll', async () => [{
    saleItemId: saleItem.id,
    quantity: 1,
    sourceMovementId: 'movement-1'
  }]);
  const service = createSalesReturnService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    inventory: {
      restorePosSaleReturn: async () => assert.fail('Over-return must fail before changing inventory')
    },
    accountingPoster: async () => assert.fail('Over-return must fail before posting a journal')
  });

  await assert.rejects(service.create({
    saleId: 'sale-1',
    actorId: 'admin-1',
    input: {
      reason: 'Wrong item',
      items: [{ saleItemId: saleItem.id, quantity: 2, restock: true }]
    }
  }), { code: 'RETURN_QUANTITY_EXCEEDED' });
});

test('split-tender returns restore the proportional amount to the original gift card', async (context) => {
  const saleItem = {
    id: 'sale-item-gift',
    productId: '00000000-0000-4000-8000-000000000001',
    productName: 'Coffee',
    quantity: 2,
    lineTotal: '200.00',
    unitPrice: '100.00',
    costPrice: '5.00'
  };
  const sale = {
    id: 'sale-gift',
    status: 'done',
    items: [saleItem],
    subtotal: '200.00',
    total: '200.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    paymentMethod: 'cash',
    giftCardAmount: '100.00',
    giftCardId: 'gift-card-1'
  };
  let createdReturn;
  let createdGiftCardTransaction;
  let updatedBalance;
  let postedReturn;
  const giftCard = {
    id: 'gift-card-1',
    balance: '0.00',
    initialBalance: '100.00',
    status: 'depleted',
    expiresAt: null,
    async update(values) { updatedBalance = values.balance; }
  };
  context.mock.method(Sale, 'findByPk', async () => sale);
  context.mock.method(SaleReturn, 'findOne', async () => null);
  context.mock.method(SaleReturn, 'findAll', async () => []);
  context.mock.method(SaleReturn, 'create', async (values) => {
    createdReturn = { ...values, id: 'return-gift', createdAt: new Date().toISOString() };
    return createdReturn;
  });
  context.mock.method(SaleReturn, 'findByPk', async () => ({
    get: () => ({
      ...createdReturn,
      sale: { id: sale.id, total: sale.total, paymentMethod: sale.paymentMethod },
      lines: []
    })
  }));
  context.mock.method(SaleReturnLine, 'findAll', async () => []);
  context.mock.method(SaleReturnLine, 'bulkCreate', async () => []);
  context.mock.method(InventoryEvent, 'findOne', async () => null);
  context.mock.method(PosGiftCard, 'findByPk', async () => giftCard);
  context.mock.method(PosGiftCardTransaction, 'create', async (values) => {
    createdGiftCardTransaction = values;
  });

  const service = createSalesReturnService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    inventory: { restorePosSaleReturn: async () => {} },
    accountingPoster: async (saleReturn) => { postedReturn = saleReturn; }
  });
  const result = await service.create({
    saleId: sale.id,
    actorId: 'admin-1',
    input: {
      reason: 'One item returned',
      items: [{ saleItemId: saleItem.id, quantity: 1, restock: false }]
    }
  });

  assert.equal(result.refundAmount, '100.00');
  assert.equal(result.giftCardRefundAmount, '50.00');
  assert.equal(result.refundPaymentMethod, 'cash');
  assert.equal(updatedBalance, '50.00');
  assert.equal(createdGiftCardTransaction.transactionType, 'refund');
  assert.equal(createdGiftCardTransaction.saleReturnId, 'return-gift');
  assert.equal(postedReturn.giftCardRefundAmount, '50.00');
});

test('store-credit refunds are credited to the registered customer account', async (context) => {
  const saleItem = {
    id: 'sale-item-credit',
    productId: '00000000-0000-4000-8000-000000000001',
    productName: 'Coffee',
    quantity: 2,
    lineTotal: '200.00',
    unitPrice: '100.00',
    costPrice: '5.00'
  };
  const sale = {
    id: 'sale-credit',
    status: 'done',
    customerId: 'customer-credit',
    items: [saleItem],
    subtotal: '200.00',
    total: '200.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    paymentMethod: 'store_credit',
    giftCardAmount: '0.00',
    storeCreditAmount: '200.00'
  };
  let createdReturn;
  let storeCreditTransaction;
  const customer = {
    id: sale.customerId,
    active: true,
    storeCreditBalance: '10.00',
    async update(values) { Object.assign(this, values); }
  };
  context.mock.method(Sale, 'findByPk', async () => sale);
  context.mock.method(SaleReturn, 'findOne', async () => null);
  context.mock.method(SaleReturn, 'findAll', async () => []);
  context.mock.method(SaleReturn, 'create', async (values) => {
    createdReturn = { ...values, id: 'return-credit', createdAt: new Date().toISOString() };
    return createdReturn;
  });
  context.mock.method(SaleReturn, 'findByPk', async () => ({
    get: () => ({ ...createdReturn, sale: { id: sale.id, total: sale.total, paymentMethod: sale.paymentMethod }, lines: [] })
  }));
  context.mock.method(SaleReturnLine, 'findAll', async () => []);
  context.mock.method(SaleReturnLine, 'bulkCreate', async () => []);
  context.mock.method(InventoryEvent, 'findOne', async () => null);
  context.mock.method(Customer, 'findByPk', async () => customer);
  context.mock.method(CustomerStoreCreditTransaction, 'create', async (values) => {
    storeCreditTransaction = values;
  });
  const service = createSalesReturnService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    inventory: { restorePosSaleReturn: async () => {} },
    accountingPoster: async () => {}
  });

  const result = await service.create({
    saleId: sale.id,
    actorId: 'admin-1',
    input: {
      reason: 'One item returned',
      refundPaymentMethod: 'store_credit',
      items: [{ saleItemId: saleItem.id, quantity: 1, restock: false }]
    }
  });

  assert.equal(result.refundAmount, '100.00');
  assert.equal(result.storeCreditRefundAmount, '100.00');
  assert.equal(result.refundPaymentMethod, 'store_credit');
  assert.equal(customer.storeCreditBalance, '110.00');
  assert.equal(storeCreditTransaction.transactionType, 'credit');
  assert.equal(storeCreditTransaction.saleReturnId, 'return-credit');
});

test('customer return history is constrained to sales owned by that account', async (context) => {
  let query;
  context.mock.method(SaleReturn, 'findAndCountAll', async (options) => {
    query = options;
    return { rows: [], count: 0 };
  });
  const service = createSalesReturnService();

  const result = await service.listMine('customer-account-1', { page: 1, limit: 10 });

  const saleScope = query.include.find((include) => include.as === 'sale');
  assert.deepEqual(saleScope.where, { userId: 'customer-account-1' });
  assert.equal(saleScope.required, true);
  assert.deepEqual(result, { data: [], pagination: { page: 1, limit: 10, total: 0 } });
});

test('inventory request schemas validate receipt batches, serials, transfers, and stocktake counts', () => {
  const validReceipt = requestSchemas.inventoryReceipt.validate({
    lines: [{
      itemType: 'product',
      itemId: '00000000-0000-4000-8000-000000000001',
      quantity: '2',
      unitCost: '250',
      lotNumber: 'LOT-1',
      expiryDate: '2027-01-31'
    }]
  });
  assert.equal(validReceipt.error, undefined);
  assert.ok(requestSchemas.inventoryReceipt.validate({
    lines: [{
      itemType: 'product',
      itemId: '00000000-0000-4000-8000-000000000001',
      quantity: '0',
      unitCost: '250'
    }]
  }).error);
  assert.ok(requestSchemas.inventoryAdjustment.validate({
    locationId: '00000000-0000-4000-8000-000000000001',
    itemType: 'product',
    itemId: '00000000-0000-4000-8000-000000000002',
    direction: 'out',
    quantity: '1',
    reason: 'Stock correction',
    serialNumbers: ['SN-1', 'SN-1']
  }).error);
  assert.equal(requestSchemas.inventoryStocktakeCreate.validate({
    locationId: '00000000-0000-4000-8000-000000000001',
    countDate: '2026-01-01',
    lines: [{
      itemType: 'product',
      itemId: '00000000-0000-4000-8000-000000000002',
      countedQuantity: 0
    }]
  }).error, undefined);
});

test('inventory approval and historical report queries validate decision notes and date ranges', () => {
  assert.equal(requestSchemas.inventoryApprovalRejection.validate({
    decisionNote: 'Perlu hitung ulang'
  }).error, undefined);
  assert.ok(requestSchemas.inventoryApprovalRejection.validate({ decisionNote: 'No' }).error);
  assert.equal(requestSchemas.inventoryReportQuery.validate({
    from: '2026-02-01',
    to: '2026-02-28',
    warehouseId: '00000000-0000-4000-8000-000000000001',
    deadStockDays: 180
  }).error, undefined);
  assert.ok(requestSchemas.inventoryReportQuery.validate({
    from: '2026-03-01',
    to: '2026-02-28'
  }).error);
  assert.ok(requestSchemas.inventoryReportQuery.validate({
    from: '2026-02-01',
    to: '2026-02-28',
    deadStockDays: 10
  }).error);
});

function inventoryApprovalFixture({ inventory = {}, erp = {} } = {}) {
  const rows = new Map();
  let listOptions;
  const approvalModel = {
    async create(values) {
      const row = {
        ...values,
        get() { return this; },
        async update(changes) { Object.assign(this, changes); return this; }
      };
      rows.set(row.id, row);
      return row;
    },
    async findByPk(id) { return rows.get(id) ?? null; },
    async findAndCountAll(options) {
      listOptions = options;
      return { rows: [], count: 0 };
    }
  };
  const userNotifications = [];
  const service = createInventoryApprovalService({
    db: { async transaction(callback) { return callback({ LOCK: { UPDATE: 'UPDATE' } }); } },
    inventory,
    erp,
    approvalModel,
    userNotificationModel: { async create(values) { userNotifications.push(values); } },
    userModel: {},
    locationModel: { async findByPk() { return { warehouseId: 'warehouse-1' }; } },
    stocktakeModel: { async findByPk() { return { locationId: 'location-1' }; } },
    warehouseModel: { async findByPk() { return { branchId: 'branch-1' }; } }
  });
  return { service, rows, userNotifications, getListOptions: () => listOptions };
}

test('inventory approval cannot be decided by its requester', async () => {
  const { service } = inventoryApprovalFixture();
  const request = await service.createRequest('adjustment', { locationId: 'location-1', quantity: '1' }, 'requester');

  await assert.rejects(service.approve(request.id, 'requester'), { code: 'SELF_APPROVAL_FORBIDDEN' });
  await assert.rejects(service.reject(request.id, 'requester', 'Not allowed'), {
    code: 'SELF_APPROVAL_FORBIDDEN'
  });
});

test('inventory approval runs adjustment and records the result atomically', async () => {
  let actionArguments;
  const { service, userNotifications } = inventoryApprovalFixture({
    inventory: {
      async adjust(payload, actorId, transaction) {
        actionArguments = { payload, actorId, transaction };
        return { eventId: 'event-1' };
      }
    }
  });
  const payload = { locationId: 'location-1', direction: 'in', quantity: '2' };
  const request = await service.createRequest('adjustment', payload, 'requester');

  const decision = await service.approve(request.id, 'approver', 'Verified');

  assert.deepEqual(actionArguments.payload, payload);
  assert.equal(actionArguments.actorId, 'approver');
  assert.ok(actionArguments.transaction);
  assert.equal(decision.status, 'approved');
  assert.equal(decision.decisionBy, 'approver');
  assert.deepEqual(decision.result, { eventId: 'event-1' });
  assert.equal(userNotifications[0].userId, 'requester');
  assert.equal(userNotifications[0].data.status, 'approved');
  await assert.rejects(service.approve(request.id, 'another-admin'), {
    code: 'APPROVAL_ALREADY_DECIDED'
  });
});

test('inventory approval rejection records the decision without posting stock', async () => {
  let actionCalled = false;
  const { service, userNotifications } = inventoryApprovalFixture({
    inventory: { async adjust() { actionCalled = true; } }
  });
  const request = await service.createRequest('adjustment', { locationId: 'location-1', quantity: '1' }, 'requester');

  const decision = await service.reject(request.id, 'approver', 'Count mismatch');

  assert.equal(decision.status, 'rejected');
  assert.equal(decision.decisionBy, 'approver');
  assert.equal(decision.decisionNote, 'Count mismatch');
  assert.equal(userNotifications[0].userId, 'requester');
  assert.equal(userNotifications[0].data.status, 'rejected');
  assert.equal(actionCalled, false);
  await assert.rejects(service.reject(request.id, 'another-admin', 'Duplicate'), {
    code: 'APPROVAL_ALREADY_DECIDED'
  });
});

test('inventory approval dispatches write-off and stocktake requests', async () => {
  const calls = [];
  const { service } = inventoryApprovalFixture({
    inventory: {
      async postStocktake(id, actorId, transaction) {
        calls.push({ type: 'stocktake', id, actorId, transaction });
        return { eventId: 'stocktake-event' };
      }
    },
    erp: {
      async createLoss(payload, actorId, transaction) {
        calls.push({ type: 'writeoff', payload, actorId, transaction });
        return { id: 'loss-1' };
      }
    }
  });
  const writeoff = await service.createRequest('writeoff', { locationId: 'location-1', quantity: '1' }, 'requester');
  const stocktake = await service.createRequest('stocktake', { stocktakeId: 'stocktake-1' }, 'requester');

  await service.approve(writeoff.id, 'approver');
  await service.approve(stocktake.id, 'approver');

  assert.deepEqual(calls.map((call) => call.type), ['writeoff', 'stocktake']);
  assert.equal(calls[0].actorId, 'approver');
  assert.equal(calls[1].id, 'stocktake-1');
  assert.ok(calls.every((call) => call.transaction));
});

test('failed inventory posting leaves an approval pending', async () => {
  const { service, rows } = inventoryApprovalFixture({
    inventory: {
      async adjust() { throw new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough stock'); }
    }
  });
  const request = await service.createRequest('adjustment', { locationId: 'location-1', quantity: '2' }, 'requester');

  await assert.rejects(service.approve(request.id, 'approver'), { code: 'INSUFFICIENT_STOCK' });
  assert.equal(rows.get(request.id).status, 'pending');
});

test('inventory approval listing and decisions are restricted to assigned branches', async () => {
  const { service, getListOptions } = inventoryApprovalFixture();
  const request = await service.createRequest(
    'adjustment',
    { locationId: 'location-1', quantity: '1' },
    'requester'
  );
  const listed = await service.list({ branchIds: ['branch-1'] });

  assert.deepEqual(listed.pagination, { page: 1, limit: 20, total: 0 });
  assert.deepEqual(getListOptions().where.branchId, { [Op.in]: ['branch-1'] });
  await assert.rejects(
    service.approve(request.id, 'approver', null, ['branch-2']),
    { code: 'BRANCH_ACCESS_DENIED' }
  );
});

test('write-off approval without a location is scoped to the configured default location', async () => {
  const { service } = inventoryApprovalFixture({
    inventory: {
      async resolveDefaultLocation() {
        return { id: 'location-1' };
      }
    }
  });
  const request = await service.createRequest('writeoff', { quantity: '1' }, 'requester');

  assert.equal(request.branchId, 'branch-1');
});

test('accounting settings accept bounded POS tax rate and depreciation/write-off mappings', () => {
  const valid = requestSchemas.accountingSettingsUpdate.validate({
    taxRate: '11',
    inventoryLossExpense: '6000',
    accumulatedDepreciation: '1590'
  });
  assert.equal(valid.error, undefined);
  assert.ok(requestSchemas.accountingSettingsUpdate.validate({ taxRate: '100.01' }).error);
});

test('accounting path schemas validate the kind parameter object', () => {
  assert.equal(requestSchemas.accountingPartyKind.validate({ kind: 'customer' }).error, undefined);
  assert.equal(requestSchemas.accountingPartyKind.validate({ kind: 'vendor' }).error, undefined);
  assert.ok(requestSchemas.accountingPartyKind.validate({ kind: 'receivable' }).error);
  assert.equal(requestSchemas.accountingOpenItemKind.validate({ kind: 'receivable' }).error, undefined);
  assert.equal(requestSchemas.accountingOpenItemKind.validate({ kind: 'payable' }).error, undefined);
});

test('inventory balances expose their location association for list queries', () => {
  assert.equal(InventoryBalance.associations.location.target, InventoryLocation);
});

test('purchase list controller forwards the validated POST body filters', async (t) => {
  const query = { page: 2, limit: 10, search: 'beans' };
  let received;
  t.mock.method(erpService, 'listPurchases', async (filters) => {
    received = filters;
    return { data: [], pagination: { page: 2, limit: 10, total: 0 } };
  });
  let responseBody;
  await new Promise((resolve, reject) => {
    listPurchases(
      { body: query, validatedQuery: undefined },
      { json(value) { responseBody = value; resolve(); } },
      reject
    );
  });
  assert.equal(received, query);
  assert.deepEqual(responseBody.pagination, { page: 2, limit: 10, total: 0 });
});

test('image validator verifies file signatures against declared MIME types', () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const jpeg = Buffer.from([255, 216, 255, 0]);
  assert.equal(getVerifiedImageExtension(png, 'image/png'), 'png');
  assert.equal(getVerifiedImageExtension(jpeg, 'image/jpeg'), 'jpg');
  assert.equal(getVerifiedImageExtension(png, 'image/jpeg'), null);
  assert.equal(getVerifiedImageExtension(Buffer.from('not an image'), 'image/png'), null);
});

test('product image replacement stores a generated public URL and removes old image', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'pos-product-image-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const oldFilename = `${randomUUID()}.png`;
  const oldImage = join(directory, 'products', oldFilename);
  const oldProduct = { id: 'product-1', imageUrl: `/uploads/products/${oldFilename}` };
  await mkdir(join(directory, 'products'), { recursive: true });
  await writeFile(oldImage, 'old image');
  const product = { ...oldProduct };
  const repository = {
    async findById() { return { ...product }; },
    async update(_id, values) { Object.assign(product, values); return { ...product }; }
  };
  const service = createProductService({ productRepository: repository, uploadsDir: directory });
  const source = join(directory, 'incoming.upload');
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  await writeFile(source, png);

  const updated = await service.replaceProductImage('product-1', {
    path: source,
    mimetype: 'image/png'
  });
  assert.match(updated.imageUrl, /^\/uploads\/products\/[\da-f-]{36}\.png$/);
  assert.deepEqual(await readFile(join(directory, 'products', updated.imageUrl.split('/').at(-1))), png);
  await assert.rejects(() => readFile(oldImage), { code: 'ENOENT' });
});

test('product image replacement rejects forged image types and removes temporary file', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'pos-invalid-image-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'incoming.upload');
  await writeFile(source, 'not an image');
  const service = createProductService({
    productRepository: { async findById() { return { id: 'product-1' }; } },
    uploadsDir: directory
  });
  await assert.rejects(() => service.replaceProductImage('product-1', {
    path: source,
    mimetype: 'image/png'
  }), { code: 'INVALID_IMAGE_CONTENT' });
  await assert.rejects(() => readFile(source), { code: 'ENOENT' });
});

test('sale item mapper creates immutable product snapshots with receipt notes', () => {
  const productId = 'product-1';
  const product = { id: productId, name: 'Coffee', sku: 'COF-1', salePrice: '1250.00', costPrice: '800.00', warrantyDays: 180 };
  assert.deepEqual(saleItemCreateMapper([{ productId, quantity: 2, note: 'Gift wrap' }], new Map([[productId, product]])), [{
    productId,
    promotionId: null,
    priceRuleId: null,
    productName: 'Coffee',
    sku: 'COF-1',
    warrantyDays: 180,
    itemNote: 'Gift wrap',
    unitPrice: '1250.00',
    costPrice: '800.00',
    quantity: 2,
    lineTotal: '2500.00'
  }]);
});

test('gift receipt mapper omits monetary values while preserving item notes', () => {
  const mapped = saleReceiptMapper({
    id: 'sale-1',
    giftReceipt: true,
    status: 'done',
    subtotal: '100.00',
    total: '100.00',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    items: [{
      productName: 'Coffee',
      sku: 'COF-1',
      quantity: 1,
      itemNote: 'Gift wrap',
      unitPrice: '100.00',
      lineTotal: '100.00'
    }]
  });
  assert.equal(mapped.payload.giftReceipt, true);
  assert.equal(Object.hasOwn(mapped.payload, 'total'), false);
  assert.equal(Object.hasOwn(mapped.payload.items[0], 'unitPrice'), false);
  assert.equal(mapped.payload.items[0].note, 'Gift wrap');
});

test('cashier product DTO does not expose product cost', () => {
  const product = { id: 'p1', name: 'Coffee', salePrice: '10.00', costPrice: '5.00' };
  assert.equal(Object.hasOwn(productDto(product), 'costPrice'), false);
  assert.equal(productDto(product, { includeCostPrice: true }).costPrice, '5.00');
  const publicProduct = productDto(product, { includeInventoryDetails: false });
  assert.equal(Object.hasOwn(publicProduct, 'stock'), false);
  assert.equal(Object.hasOwn(publicProduct, 'barcode'), false);
  assert.equal(Object.hasOwn(publicProduct, 'vendorId'), false);
});

test('receipt email renders escaped product data and worker marks delivered outbox items sent', async () => {
  const payload = {
    saleId: 'sale-1',
    items: [{ name: '<script>alert(1)</script>', sku: 'SAFE-1', quantity: 1, lineTotal: '10.00' }],
    subtotal: '10.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    total: '10.00',
    amountPaid: '10.00',
    changeDue: '0.00'
  };
  const content = receiptEmailContent(payload);
  assert.ok(content.html.includes('&lt;script&gt;'));
  assert.ok(!content.html.includes('<script>'));
  const failedContent = receiptEmailContent({
    ...payload,
    paymentStatus: 'failed',
    failureReason: '<declined>'
  });
  assert.ok(failedContent.subject.includes('gagal'));
  assert.ok(failedContent.html.includes('&lt;declined&gt;'));

  const sent = [];
  let markedSent = false;
  const worker = createEmailWorker({
    transport: { async sendMail(message) { sent.push(message); } },
    repository: {
      async claimBatch() {
        return [{ id: 'outbox-1', recipient: 'buyer@example.com', payload, attempts: 1 }];
      },
      async markSent(id) { markedSent = id === 'outbox-1'; },
      async reschedule() { assert.fail('successful delivery should not be rescheduled'); }
    },
    sender: 'receipts@example.com',
    log: { error() {} }
  });
  await worker.runOnce();
  assert.equal(sent[0].to, 'buyer@example.com');
  assert.equal(sent[0].from, 'receipts@example.com');
  assert.equal(markedSent, true);
});

test('receipt email worker schedules retry when SMTP delivery fails', async () => {
  let retry;
  const worker = createEmailWorker({
    transport: { async sendMail() { throw Object.assign(new Error('temporary'), { code: 'ETIMEDOUT' }); } },
    repository: {
      async claimBatch() {
        return [{ id: 'outbox-2', recipient: 'buyer@example.com', payload: { items: [] }, attempts: 2 }];
      },
      async markSent() { assert.fail('failed delivery must not be marked sent'); },
      async reschedule(...args) { retry = args; }
    },
    sender: 'receipts@example.com',
    log: { error() {} }
  });
  await worker.runOnce();
  assert.deepEqual(retry, ['outbox-2', 2, 'ETIMEDOUT']);
});

test('Meta WhatsApp sender uses an approved template and E.164 recipient', async () => {
  let requestUrl;
  let requestOptions;
  await sendWhatsAppTemplate({
    recipient: '+6281234567890',
    payload: { saleId: 'sale-1', status: 'done' }
  }, {
    settings: {
      graphApiVersion: 'v99.0',
      phoneNumberId: '123456789',
      accessToken: 'test-token',
      templateName: 'pos_payment_status',
      languageCode: 'id'
    },
    async fetchImpl(url, options) {
      requestUrl = url;
      requestOptions = options;
      return { ok: true, status: 200 };
    }
  });
  assert.equal(requestUrl, 'https://graph.facebook.com/v99.0/123456789/messages');
  assert.equal(requestOptions.headers.authorization, 'Bearer test-token');
  const body = JSON.parse(requestOptions.body);
  assert.equal(body.to, '6281234567890');
  assert.equal(body.template.name, 'pos_payment_status');
  assert.deepEqual(body.template.components[0].parameters.map((parameter) => parameter.text), ['sale-1', 'berhasil']);
});

test('notification worker delivers WhatsApp and push outbox rows and marks them sent', async () => {
  const notifications = [
    { id: 'whatsapp-1', channel: 'whatsapp', recipient: '+6281234567890', payload: { saleId: 'sale-1', status: 'done' }, attempts: 1 },
    { id: 'push-1', channel: 'push', userId: 'cashier-1', payload: { saleId: 'sale-1', status: 'done', total: '10.00' }, attempts: 1 }
  ];
  const sent = [];
  const marked = [];
  const worker = createNotificationWorker({
    repository: {
      async claimBatch() { return notifications; },
      async markSent(id) { marked.push(id); },
      async reschedule() { assert.fail('successful notification should not be retried'); }
    },
    deviceRepository: {
      async findActiveByUser(userId) {
        assert.equal(userId, 'cashier-1');
        return [{ id: 'device-1', token: 'registered-firebase-device-token' }];
      },
      async deactivate() {}
    },
    messaging: {
      async sendEachForMulticast(message) {
        sent.push(message);
        return { responses: [{ success: true }] };
      }
    },
    async sendWhatsApp(notification) { sent.push(notification); },
    log: { error() {} }
  });
  await worker.runOnce();
  assert.deepEqual(marked, ['whatsapp-1', 'push-1']);
  assert.equal(sent[0].channel, 'whatsapp');
  assert.equal(sent[1].tokens[0], 'registered-firebase-device-token');
  assert.equal(sent[1].data.status, 'done');
});

test('notification worker retries failed WhatsApp provider delivery', async () => {
  let retry;
  const worker = createNotificationWorker({
    repository: {
      async claimBatch() {
        return [{
          id: 'whatsapp-2',
          channel: 'whatsapp',
          recipient: '+6281234567890',
          payload: { saleId: 'sale-2', status: 'failed' },
          attempts: 3
        }];
      },
      async markSent() { assert.fail('failed notification must not be marked sent'); },
      async reschedule(...args) { retry = args; }
    },
    async sendWhatsApp() { throw Object.assign(new Error('provider failed'), { code: 'META_WHATSAPP_HTTP_503' }); },
    log: { error() {} }
  });
  await worker.runOnce();
  assert.deepEqual(retry, ['whatsapp-2', 3, 'META_WHATSAPP_HTTP_503']);
});

test('Xendit gateway creates an IDR invoice and returns its secure payment URL', async () => {
  const requests = [];
  const gateway = createXenditPaymentGateway({
    secretKey: 'test-secret-key',
    async fetchImpl(url, options = {}) {
      requests.push({ url: String(url), options });
      if (options.method === 'POST') {
        return {
          ok: true,
          async json() {
            return {
              id: 'invoice-1',
              status: 'PENDING',
              invoice_url: 'https://checkout.xendit.co/web/abc'
            };
          }
        };
      }
      return { ok: true, async json() { return []; } };
    }
  });
  assert.deepEqual(await gateway.charge({
    saleId: '00000000-0000-4000-8000-000000000001',
    amount: '10000.00',
    payerEmail: 'buyer@example.com'
  }), {
    pending: true,
    paymentUrl: 'https://checkout.xendit.co/web/abc',
    reference: 'invoice-1'
  });
  assert.equal(requests[0].url, 'https://api.xendit.co/v2/invoices?external_id=00000000-0000-4000-8000-000000000001');
  assert.equal(requests[1].options.headers.authorization, `Basic ${Buffer.from('test-secret-key:').toString('base64')}`);
  const body = JSON.parse(requests[1].options.body);
  assert.equal(body.amount, 10000);
  assert.equal(body.currency, 'IDR');
  assert.equal(body.external_id, '00000000-0000-4000-8000-000000000001');
  assert.equal(body.payer_email, 'buyer@example.com');
});

test('Xendit gateway rejects fractional IDR amounts', async () => {
  const gateway = createXenditPaymentGateway({
    secretKey: 'test-secret-key',
    async fetchImpl() { assert.fail('invalid amount must be rejected before provider call'); }
  });
  await assert.rejects(() => gateway.charge({
    saleId: 'sale-1',
    amount: '10.50'
  }), { code: 'XENDIT_INVALID_AMOUNT' });
});

test('Xendit callback token middleware compares secret values and rejects invalid tokens', () => {
  let continued = false;
  const next = (error) => { if (!error) continued = true; };
  verifyXenditCallback({
    get: () => 'test-xendit-callback-token-with-enough-length'
  }, {}, next);
  assert.equal(continued, true);

  let denied;
  verifyXenditCallback({ get: () => 'wrong-callback-token' }, {}, (error) => { denied = error; });
  assert.equal(denied.status, 401);
  assert.equal(denied.code, 'INVALID_WEBHOOK_TOKEN');
});

test('Xendit invoice webhook validates sale ID, final status, amount, and currency', () => {
  const valid = requestSchemas.xenditInvoiceWebhook.validate({
    external_id: '00000000-0000-4000-8000-000000000001',
    status: 'paid',
    paid_amount: 10000,
    currency: 'idr',
    payment_method: 'QRIS'
  }, { abortEarly: false, convert: true });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.status, 'PAID');
  assert.equal(valid.value.currency, 'IDR');
  assert.ok(requestSchemas.xenditInvoiceWebhook.validate({
    external_id: '00000000-0000-4000-8000-000000000001',
    status: 'PAID',
    paid_amount: '10000.001'
  }).error);
  assert.ok(requestSchemas.xenditInvoiceWebhook.validate({
    external_id: 'not-a-uuid',
    status: 'PENDING'
  }).error);
});

test('Jakarta daily report uses local calendar date and UTC report boundaries', () => {
  const date = getDateInTimeZone(new Date('2026-11-24T15:00:00.000Z'), 'Asia/Jakarta');
  assert.equal(date, '2026-11-24');
  assert.equal(localMidnightToUtc(date, 'Asia/Jakarta').toISOString(), '2026-11-23T17:00:00.000Z');
  assert.equal(localMidnightToUtc('2026-11-25', 'Asia/Jakarta').toISOString(), '2026-11-24T17:00:00.000Z');
});

test('daily report job emails each date once with a Jakarta daily report', async () => {
  const messages = [];
  const claimed = new Set();
  const reports = [];
  let markedSent = false;
  const job = createDailyReportJob({
    mailer: { async sendMail(message) { messages.push(message); } },
    recipient: 'ops@example.com',
    sender: 'reports@example.com',
    timezone: 'Asia/Jakarta',
    clock: () => new Date('2026-11-24T15:00:00.000Z'),
    runRepository: {
      async claim(date) {
        if (claimed.has(date)) return false;
        claimed.add(date);
        return true;
      },
      async markSent(date) { markedSent = date === '2026-11-24'; },
      async release() {}
    },
    async reportService(input) {
      reports.push(input);
      return {
        date: input.date,
        timeZone: input.timeZone,
        revenue: '10000.00',
        transactionCount: 1,
        topProducts: [{ productName: '<Coffee>', sku: 'COF-1', quantity: 1, revenue: '10000.00' }]
      };
    },
    log: { error() {} }
  });
  assert.deepEqual(await job.runForDate(), { sent: true, date: '2026-11-24' });
  assert.deepEqual(await job.runForDate(), { sent: false, skipped: true, date: '2026-11-24' });
  assert.equal(reports[0].timeZone, 'Asia/Jakarta');
  assert.equal(messages[0].to, 'ops@example.com');
  assert.equal(messages[0].from, 'reports@example.com');
  assert.ok(messages[0].html.includes('&lt;Coffee&gt;'));
  assert.equal(markedSent, true);
});

test('daily report worker releases its date claim after email failure', async () => {
  let released;
  const job = createDailyReportJob({
    mailer: { async sendMail() { throw Object.assign(new Error('SMTP failed'), { code: 'ETIMEDOUT' }); } },
    recipient: 'ops@example.com',
    timezone: 'Asia/Jakarta',
    clock: () => new Date('2026-11-24T15:00:00.000Z'),
    runRepository: {
      async claim() { return true; },
      async markSent() { assert.fail('failed email must not be marked sent'); },
      async release(date, code) { released = [date, code]; }
    },
    async reportService(input) {
      return { ...input, revenue: '0.00', transactionCount: 0, topProducts: [] };
    }
  });
  await assert.rejects(() => job.runForDate(), { code: 'ETIMEDOUT' });
  assert.deepEqual(released, ['2026-11-24', 'ETIMEDOUT']);
});

test('authorization denies a user without the required role', () => {
  const middleware = authorize('admin');
  const next = mock.fn();
  middleware({ user: { role: 'kasir' } }, {}, next);
  assert.equal(next.mock.calls[0].arguments[0].status, 403);
  assert.equal(next.mock.calls[0].arguments[0].code, 'FORBIDDEN');
});

test('authorization allows a user with the required role', () => {
  const middleware = authorize('admin', 'kasir');
  const next = mock.fn();
  let continued = false;
  middleware({ user: { role: 'kasir' } }, {}, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(next.mock.calls.length, 0);
});

test('health liveness and centralized not-found handler respond over HTTP', async (context) => {
  const server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const address = server.address();
  const live = await fetch(`http://127.0.0.1:${address.port}/health/live`);
  assert.equal(live.status, 200);
  assert.equal(live.headers.get('etag'), null);
  assert.deepEqual(await live.json(), { message: 'Success', data: { status: 'ok' } });
  const missing = await fetch(`http://127.0.0.1:${address.port}/missing`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { message: 'Route not found', code: 'NOT_FOUND' });
});

test('API responses are not cached or returned as conditional 304 responses', async (context) => {
  context.mock.method(redis, 'eval', async () => 1);
  const server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  const response = await fetch(
    `http://127.0.0.1:${address.port}/api/v1/hris/recruitment/openings?page=1&limit=100`,
    { headers: { 'If-None-Match': 'W/"cached-hris-response"' } },
  );
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('etag'), null);
});

test('mounts salesman and ERP resource routes behind authentication', async (context) => {
  context.mock.method(redis, 'eval', async () => 1);
  const server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  const routes = [
    ['POST', '/api/v1/salesmen/q'],
    ['POST', '/api/v1/salesmen'],
    ['PATCH', '/api/v1/salesmen/550e8400-e29b-41d4-a716-446655440030'],
    ['DELETE', '/api/v1/salesmen/550e8400-e29b-41d4-a716-446655440030'],
    ['POST', '/api/v1/customers/q'],
    ['POST', '/api/v1/vendors/q'],
    ['POST', '/api/v1/raw-materials/q'],
    ['POST', '/api/v1/equipment/q'],
    ['GET', '/api/v1/purchases'],
    ['GET', '/api/v1/inventory-losses'],
    ['GET', '/api/v1/accounting/assets'],
    ['POST', '/api/v1/accounting/cash-transactions'],
    ['GET', '/api/v1/accounting/pos-settings']
  ];

  for (const [method, path] of routes) {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {})
    });
    assert.equal(response.status, 401, `${method} ${path} should be registered and require auth`);
    assert.equal((await response.json()).code, 'UNAUTHORIZED');
  }
});

function saleServiceFixture({
  stock = 5,
  reserveResult = true,
  emailEnabled = false,
  models,
  userNotificationModel,
  merchandising
} = {}) {
  let saved;
  let reserveCalls = 0;
  let reservedItems = [];
  const product = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Coffee',
    sku: 'COF-1',
    salePrice: '10000.00',
    stock,
    active: true
  };
  const productRepository = {
    async findByIds() { return [product]; },
  };
  const inventory = {
    async reservePosSale({ items }) {
      reserveCalls += 1;
      reservedItems = items;
      const quantity = items.reduce((total, item) => total + item.quantity, 0);
      if (!reserveResult || product.stock < quantity) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', 'Insufficient stock');
      }
      product.stock -= quantity;
      return {
        warehouseId: 'warehouse-main',
        costByItemId: new Map(items.map((item) => [item.productId, '20.00']))
      };
    }
  };
  const saleRepository = {
    async findByIdempotencyKey() { return saved; },
    async createWithOutbox(data) {
      saved = {
        id: randomUUID(),
        status: data.sale.status,
        requestHash: data.sale.requestHash,
        ...data.sale,
        items: data.items
      };
      return saved;
    }
  };
  const sequelizeClient = {
    async transaction(callback) {
      const before = product.stock;
      try {
        return await callback({ LOCK: { UPDATE: 'UPDATE' } });
      } catch (error) {
        product.stock = before;
        throw error;
      }
    }
  };
  return {
    service: createSaleService({
      sequelizeClient,
      productRepository,
      inventory,
      merchandising: merchandising ?? { async assertCheckoutProducts() { return new Map(); } },
      saleRepository,
      emailEnabled,
      inventoryAlerts: { async notifyPosSaleLowStock() {} },
      userNotificationModel: userNotificationModel ?? { async create() {} },
      models: {
        CashierShift: { async findOne() { return null; } },
        Customer: {
          async findByPk(...args) { return Customer.findByPk(...args); },
          async findOne(...args) { return Customer.findOne(...args); }
        },
        LoyaltyTransaction: { async create(...args) { return LoyaltyTransaction.create(...args); } },
        PosPriceRule: { async findAll() { return []; } },
        PosPromotion: { async findAll() { return []; } },
        ...models
      },
      taxRateProvider: async () => ({ taxRate: '10' })
    }),
    product,
    getSaved: () => saved,
    getReserveCalls: () => reserveCalls,
    getReservedItems: () => reservedItems
  };
}

test('reserves stock and creates a waiting sale with product snapshots and outbox', async () => {
  const fixture = saleServiceFixture();
  const sale = await fixture.service.createSale({
    input: { ...saleInput(), taxRate: '0' },
    userId: randomUUID(),
    idempotencyKey: 'checkout-00001'
  });

  assert.equal(sale.status, 'waiting');
  assert.equal(sale.total, '10450.00');
  assert.equal(sale.taxRate, '10');
  assert.equal(sale.items[0].productName, 'Coffee');
  assert.equal(sale.items[0].sku, 'COF-1');
  assert.equal(fixture.product.stock, 4);
});

test('checkout blocks branch-held products and applies a configured clearance price', async () => {
  const productId = '00000000-0000-4000-8000-000000000001';
  const fixture = saleServiceFixture({
    merchandising: {
      async assertCheckoutProducts(productIds) {
        assert.deepEqual(productIds, [productId]);
        return new Map([[productId, { status: 'clearance', markdownPrice: '8000.00' }]]);
      }
    }
  });
  const sale = await fixture.service.createSale({
    input: saleInput(),
    userId: randomUUID()
  });
  assert.equal(sale.subtotal, '8000.00');
  assert.equal(sale.items[0].unitPrice, '8000.00');

  const blockedFixture = saleServiceFixture({
    merchandising: {
      async assertCheckoutProducts() {
        throw new AppError(409, 'PRODUCT_NOT_SELLABLE', 'Held');
      }
    }
  });
  await assert.rejects(() => blockedFixture.service.createSale({
    input: saleInput(),
    userId: randomUUID()
  }), { code: 'PRODUCT_NOT_SELLABLE' });
  assert.equal(blockedFixture.getReserveCalls(), 0);
});

test('POS store-credit tender debits the locked customer balance and records its ledger entry', async () => {
  const customer = {
    id: 'customer-store-credit',
    active: true,
    storeCreditBalance: '20000.00',
    async update(values) { Object.assign(this, values); }
  };
  let ledgerEntry;
  const fixture = saleServiceFixture({
    models: {
      Customer: { async findByPk() { return customer; } },
      CustomerStoreCreditTransaction: {
        async create(values) { ledgerEntry = values; }
      }
    }
  });
  const sale = await fixture.service.createSale({
    input: {
      ...saleInput(),
      customerId: customer.id,
      paymentMethod: 'store_credit',
      amountPaid: '0',
      storeCreditAmount: '10450'
    },
    userId: 'cashier-1'
  });

  assert.equal(sale.total, '10450.00');
  assert.equal(sale.storeCreditAmount, '10450.00');
  assert.equal(customer.storeCreditBalance, '9550.00');
  assert.equal(ledgerEntry.transactionType, 'redeem');
  assert.equal(ledgerEntry.saleId, sale.id);
  assert.equal(ledgerEntry.balanceAfter, '9550.00');
});

test('customer online checkout links the account profile and records no received payment', async () => {
  const userId = randomUUID();
  const customer = {
    id: 'customer-account-1',
    userId,
    active: true,
    email: 'buyer@example.com',
    phone: '+6281234567890',
    loyaltyPoints: 0
  };
  const notifications = [];
  const fixture = saleServiceFixture({
    userNotificationModel: {
      async create(values, options) { notifications.push({ values, options }); }
    },
    models: {
      Customer: {
        async findOne({ where }) {
          assert.equal(where.userId, userId);
          return customer;
        }
      },
      CashierShift: { async findOne() { return null; } },
      PosPromotion: { async findAll() { return []; } }
    }
  });
  const sale = await fixture.service.createSale({
    input: {
      items: [{ productId: '00000000-0000-4000-8000-000000000001', quantity: 1 }],
      channel: 'online',
      paymentMethod: 'bank_transfer',
      fulfillment: { type: 'pickup', pickupLocation: 'Cabang Utama' },
      discount: { type: 'amount', value: '0' }
    },
    userId,
    requester: { id: userId, role: 'customer' }
  });

  assert.equal(sale.customerId, customer.id);
  assert.equal(sale.customerEmail, customer.email);
  assert.equal(sale.amountPaid, '0.00');
  assert.equal(sale.changeDue, '0.00');
  assert.equal(sale.status, 'waiting');
  assert.equal(notifications[0].values.userId, userId);
  assert.equal(notifications[0].values.category, 'order');
  assert.equal(notifications[0].values.data.saleId, sale.id);
});

test('checkout passes a selected inventory reservation to the POS stock issue', async () => {
  const fixture = saleServiceFixture();
  const input = saleInput();
  input.items[0].reservationId = '00000000-0000-4000-8000-000000000009';

  await fixture.service.createSale({
    input,
    userId: randomUUID(),
    idempotencyKey: 'checkout-reserved-01'
  });

  assert.equal(fixture.getReservedItems()[0].reservationId, input.items[0].reservationId);
});

test('rejects insufficient stock without creating a sale', async () => {
  const fixture = saleServiceFixture({ stock: 0 });
  await assert.rejects(() => fixture.service.createSale({
    input: saleInput(1),
    userId: randomUUID(),
    idempotencyKey: 'checkout-00002'
  }), { code: 'INSUFFICIENT_STOCK' });
  assert.equal(fixture.getSaved(), undefined);
  assert.equal(fixture.getReserveCalls(), 1);
});

test('rejects receipt requests when SMTP delivery is not configured', async () => {
  const fixture = saleServiceFixture();
  await assert.rejects(() => fixture.service.createSale({
    input: { ...saleInput(), customerEmail: 'buyer@example.com' },
    userId: randomUUID(),
    idempotencyKey: 'checkout-email-1'
  }), { status: 503, code: 'EMAIL_NOT_CONFIGURED' });
  assert.equal(fixture.getSaved(), undefined);
  assert.equal(fixture.getReserveCalls(), 0);
});

test('rejects WhatsApp opt-in if WhatsApp provider is not configured', async () => {
  const fixture = saleServiceFixture();
  await assert.rejects(() => fixture.service.createSale({
    input: {
      ...saleInput(),
      customerPhone: '+6281234567890',
      whatsappOptIn: true
    },
    userId: randomUUID(),
    idempotencyKey: 'checkout-whatsapp-1'
  }), { status: 503, code: 'WHATSAPP_NOT_CONFIGURED' });
  assert.equal(fixture.getSaved(), undefined);
  assert.equal(fixture.getReserveCalls(), 0);
});

test('stores a normalized customer receipt address with the pending sale', async () => {
  const fixture = saleServiceFixture({ emailEnabled: true });
  const sale = await fixture.service.createSale({
    input: { ...saleInput(), customerEmail: 'buyer@example.com' },
    userId: randomUUID(),
    idempotencyKey: 'checkout-email-2'
  });
  assert.equal(sale.customerEmail, 'buyer@example.com');
});

test('idempotency replays identical requests without reserving stock twice', async () => {
  const fixture = saleServiceFixture();
  const request = {
    input: saleInput(),
    userId: randomUUID(),
    idempotencyKey: 'checkout-00003'
  };
  const first = await fixture.service.createSale(request);
  const second = await fixture.service.createSale(request);
  assert.equal(second.id, first.id);
  assert.equal(fixture.getReserveCalls(), 1);
  await assert.rejects(() => fixture.service.createSale({
    ...request,
    input: saleInput(2)
  }), { code: 'IDEMPOTENCY_CONFLICT' });
});

test('purchase service creates an inventory receipt and records purchase snapshots', async () => {
  let receipt;
  const purchaseRow = {
    id: 'purchase-1', vendorId: 'vendor-1', purchaseDate: '2026-01-02', invoiceNumber: null,
    total: '12.00', notes: null, createdAt: new Date(),
    Vendor: { name: 'Vendor' },
    items: [{ id: 'purchase-item-1', rawMaterialId: 'material-1', materialName: 'Beans', sku: 'BEAN', quantity: '2.000', unitCost: '6.00', lineTotal: '12.00' }],
    get() { return this; }
  };
  const service = createErpService({
    db: { async transaction(callback) { return callback({}); } },
    accountingPoster: async () => {},
    repo: {
      async findVendor() { return { id: 'vendor-1', active: true }; },
      async findMaterials() { return [{ id: 'material-1', name: 'Beans', sku: 'BEAN', stock: '3.000', unitCost: '5.00' }]; },
      async createPurchase() { return purchaseRow; }
    },
    inventory: {
      async receive(input, actorId, transaction) { receipt = { input, actorId, transaction }; }
    }
  });
  const result = await service.createPurchase({
    vendorId: 'vendor-1', purchaseDate: '2026-01-02',
    items: [{ rawMaterialId: 'material-1', quantity: '2.000', unitCost: '6.00' }]
  });
  assert.equal(receipt.input.eventType, 'receipt');
  assert.equal(receipt.input.reference, purchaseRow.id);
  assert.deepEqual(receipt.input.lines, [{
    itemType: 'raw-material', itemId: 'material-1', quantity: '2.000', unitCost: '6.00',
    lotNumber: undefined, expiryDate: undefined, serialNumbers: []
  }]);
  assert.equal(result.vendorName, 'Vendor');
  assert.deepEqual(result.items[0], {
    id: 'purchase-item-1', rawMaterialId: 'material-1', materialName: 'Beans', sku: 'BEAN',
    quantity: '2.000', unitCost: '6.00', lineTotal: '12.00', lotNumber: null, expiryDate: null
  });
  assert.equal(result.total, '12.00');
});

test('inventory write-off refuses to make stock negative', async () => {
  const service = createErpService({
    db: { async transaction(callback) { return callback({}); } },
    inventory: {
      async writeOff() { throw new AppError(409, 'INSUFFICIENT_STOCK', 'not enough inventory'); }
    },
    repo: { async createLoss() { throw new Error('loss record should not be written'); } }
  });
  await assert.rejects(() => service.createLoss({
    inventoryType: 'raw-material', rawMaterialId: randomUUID(), quantity: '1.000',
    reason: 'damaged', occurredAt: '2026-01-02'
  }, randomUUID()), { code: 'INSUFFICIENT_STOCK' });
});

test('salesman cannot create a sale for another salesperson customer', async (t) => {
  t.mock.method(Customer, 'findByPk', async () => ({ active: true, salesmanId: 'other-salesman' }));
  const fixture = saleServiceFixture();
  await assert.rejects(() => fixture.service.createSale({
    input: { ...saleInput(), customerId: randomUUID() },
    userId: randomUUID(),
    requester: { id: 'salesman-1', role: 'salesman' }
  }), { code: 'CUSTOMER_NOT_ASSIGNED' });
  assert.equal(fixture.getSaved(), undefined);
});

test('profit-loss report uses done-sale revenue, cost snapshots, and write-offs', async () => {
  const service = createErpService({
    repo: {
      async profitLoss() {
        return {
          sales: [{ total: '100.00', items: [{ costPrice: '15.00', quantity: 2 }] }],
          losses: [{ totalCost: '10.00' }]
        };
      }
    }
  });
  assert.deepEqual(await service.reportProfitLoss({ from: '2026-01-01', to: '2026-01-31' }), {
    from: '2026-01-01', to: '2026-01-31', revenue: '100.00', cogs: '30.00',
    writeOffs: '10.00', grossProfit: '70.00', netProfit: '60.00'
  });
});

function paymentFixture(status = 'waiting', {
  whatsappOptIn = false,
  pushEnabled = false,
  customerId = null,
  channel = 'in_store',
  paymentMethod,
  gateway,
  loyaltyPolicy,
  loyaltyPoints = {
    async earn({ customer, points }) {
      const balance = Number(customer.loyaltyPoints) + points;
      await customer.update({ loyaltyPoints: balance });
      return balance;
    },
    async restoreFailedRedemption({ customer, points }) {
      await customer.update({ loyaltyPoints: Number(customer.loyaltyPoints) + points });
    }
  },
  paymentTransaction = {}
} = {}) {
  const sale = {
    id: 'sale-1',
    userId: 'cashier-1',
    customerId,
    channel,
    ...(paymentMethod ? { paymentMethod } : {}),
    status,
    total: '10.00',
    subtotal: '10.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    amountPaid: '10.00',
    changeDue: '0.00',
    customerEmail: 'buyer@example.com',
    customerPhone: whatsappOptIn ? '+6281234567890' : null,
    customerWhatsappOptIn: whatsappOptIn,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    items: [{
      productId: 'product-1',
      productName: 'Coffee',
      sku: 'COF-1',
      unitPrice: '5.00',
      quantity: 2,
      lineTotal: '10.00'
    }],
    async update(values) { Object.assign(this, values); }
  };
  let refundCount = 0;
  let gatewayCalls = 0;
  let receiptCount = 0;
  let completedReservationCount = 0;
  const notifications = [];
  const inboxNotifications = [];
  let accountingPostCount = 0;
  const dispatchedSaleJournals = [];
  const defaultGateway = {
    async charge() {
      gatewayCalls += 1;
      return paymentFixture.result;
    }
  };
  const service = createPaymentService(gateway === undefined ? defaultGateway : gateway, {
    onStatus: async () => {},
    sequelizeClient: { async transaction(callback) { return callback(paymentTransaction); } },
    saleRepository: {
      async findById() { return sale; },
      async createReceiptOutbox({ recipient, payload }) {
        assert.equal(recipient, 'buyer@example.com');
        assert.equal(payload.saleId, sale.id);
        receiptCount += 1;
      }
    },
    notificationRepository: {
      async create(notification) { notifications.push(notification); }
    },
    userNotificationModel: {
      async create(notification) { inboxNotifications.push(notification); }
    },
    accountingPoster: async (postedSale, transaction) => {
      assert.equal(postedSale, sale);
      assert.deepEqual(transaction, paymentTransaction);
      accountingPostCount += 1;
    },
    saleJournalDispatcher: async (dispatchedSale, transaction) => {
      assert.deepEqual(transaction, paymentTransaction);
      dispatchedSaleJournals.push(dispatchedSale.id);
    },
    loyaltyPolicyProvider: async () => loyaltyPolicy,
    loyaltyPoints,
    pushEnabled,
    inventory: {
      async releasePosSale() { refundCount += 1; },
      async completePosSale() { completedReservationCount += 1; }
    }
  });
  return {
    service,
    sale,
    getRefundCount: () => refundCount,
    getCompletedReservationCount: () => completedReservationCount,
    getGatewayCalls: () => gatewayCalls,
    getReceiptCount: () => receiptCount,
    getAccountingPostCount: () => accountingPostCount,
    dispatchedSaleJournals,
    notifications,
    inboxNotifications
  };
}

test('manual POS cash, QRIS and EDC settle without calling an external gateway', async () => {
  paymentFixture.result = { success: false, reason: 'Gateway should not be called' };
  for (const paymentMethod of ['cash', 'qris', 'edc']) {
    const fixture = paymentFixture('waiting', { paymentMethod, gateway: null });
    const result = await fixture.service.process({ saleId: 'sale-1' });
    assert.equal(result.status, 'done');
    assert.equal(fixture.sale.status, 'done');
    assert.equal(fixture.getAccountingPostCount(), 0);
    assert.deepEqual(fixture.dispatchedSaleJournals, ['sale-1']);
  }
});

test('online payment settlement records the confirmed amount only after success', async () => {
  paymentFixture.result = { success: true, reference: 'online-payment-1' };
  const fixture = paymentFixture('waiting', { channel: 'online' });

  await fixture.service.process({ saleId: 'sale-1' });

  assert.equal(fixture.sale.status, 'done');
  assert.equal(fixture.sale.amountPaid, fixture.sale.total);
  assert.equal(fixture.sale.changeDue, '0.00');
  assert.equal(fixture.sale.paymentReference, 'online-payment-1');
  assert.equal(fixture.inboxNotifications.length, 1);
  assert.equal(fixture.inboxNotifications[0].category, 'payment');
  assert.equal(fixture.inboxNotifications[0].data.status, 'done');
});

test('successful POS payments apply configured loyalty earning and tier thresholds', async (t) => {
  paymentFixture.result = { success: true, reference: 'payment-loyalty' };
  const customer = {
    loyaltyPoints: 0,
    async update(values) { Object.assign(this, values); }
  };
  t.mock.method(Customer, 'findByPk', async () => customer);
  t.mock.method(LoyaltyTransaction, 'create', async () => ({}));
  const fixture = paymentFixture('waiting', {
    customerId: 'customer-1',
    paymentTransaction: { LOCK: { UPDATE: 'UPDATE' } },
    loyaltyPolicy: {
      spendPerEarnedPoint: '5.00',
      silverTierPoints: 2,
      goldTierPoints: 5,
      platinumTierPoints: 10
    },
    loyaltyPoints: {
      async earn({ customer, points }) {
        const balance = Number(customer.loyaltyPoints) + points;
        await customer.update({ loyaltyPoints: balance });
        return balance;
      },
      async restoreFailedRedemption() {}
    }
  });

  await fixture.service.process({ saleId: 'sale-1' });

  assert.equal(fixture.sale.loyaltyPointsEarned, 2);
  assert.equal(customer.loyaltyPoints, 2);
  assert.equal(customer.membershipTier, 'silver');
});

test('POS accounting journal balances sale, tax, and cost entries in the payment transaction', async (context) => {
  const accounts = [
    { id: 'cash-account', code: '1000', type: 'asset', active: true },
    { id: 'inventory-account', code: '1200', type: 'asset', active: true },
    { id: 'tax-account', code: '2100', type: 'liability', active: true },
    { id: 'revenue-account', code: '4000', type: 'revenue', active: true },
    { id: 'cogs-account', code: '5000', type: 'expense', active: true }
  ];
  let postedLines;
  context.mock.method(AccountingJournal, 'findOne', async () => null);
  context.mock.method(AccountingSetting, 'findByPk', async () => ({
    mappings: {
      salesRevenue: '4000',
      inventory: '1200',
      cogs: '5000',
      taxPayable: '2100',
      paymentMethods: { cash: '1000' }
    }
  }));
  context.mock.method(AccountingAccount, 'findAll', async ({ where }) => {
    const filter = where.code ?? where.id;
    const values = filter[Object.getOwnPropertySymbols(filter)[0]];
    return accounts.filter((account) => values.includes(where.code ? account.code : account.id));
  });
  context.mock.method(AccountingPeriod, 'findOne', async () => null);
  context.mock.method(AccountingJournal, 'create', async () => ({ id: 'journal-1' }));
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => {
    postedLines = lines;
    return lines;
  });

  const accounting = createAccountingService();
  const journalId = await accounting.postSaleJournal({
    id: 'sale-1',
    userId: 'cashier-1',
    paymentMethod: 'cash',
    createdAt: new Date('2026-01-02T10:00:00.000Z'),
    subtotal: '100.00',
    discountAmount: '0.00',
    taxAmount: '10.00',
    total: '110.00',
    items: [{ costPrice: '60.00', quantity: 1 }]
  }, { LOCK: { UPDATE: 'UPDATE' } });

  assert.equal(journalId, 'journal-1');
  assert.equal(postedLines.length, 5);
  assert.equal(postedLines.reduce((sum, line) => sum + Math.round(Number(line.debit) * 100), 0), 17000);
  assert.equal(postedLines.reduce((sum, line) => sum + Math.round(Number(line.credit) * 100), 0), 17000);
  assert.deepEqual(postedLines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'cash-account', debit: '110.00', credit: '0.00' },
    { accountId: 'revenue-account', debit: '0.00', credit: '100.00' },
    { accountId: 'tax-account', debit: '0.00', credit: '10.00' },
    { accountId: 'cogs-account', debit: '60.00', credit: '0.00' },
    { accountId: 'inventory-account', debit: '0.00', credit: '60.00' }
  ]);
});

test('store-credit sale posts separately to the customer-credit liability account', async (context) => {
  const accounts = [
    { id: 'inventory-account', code: '1200', type: 'asset', active: true },
    { id: 'tax-account', code: '2100', type: 'liability', active: true },
    { id: 'credit-liability', code: '2210', type: 'liability', active: true },
    { id: 'revenue-account', code: '4000', type: 'revenue', active: true },
    { id: 'cogs-account', code: '5000', type: 'expense', active: true }
  ];
  let postedLines;
  context.mock.method(AccountingJournal, 'findOne', async () => null);
  context.mock.method(AccountingSetting, 'findByPk', async () => ({ mappings: {} }));
  context.mock.method(AccountingAccount, 'findAll', async ({ where }) => {
    const filter = where.code ?? where.id;
    const values = filter[Object.getOwnPropertySymbols(filter)[0]];
    return accounts.filter((account) => values.includes(where.code ? account.code : account.id));
  });
  context.mock.method(AccountingPeriod, 'findOne', async () => null);
  context.mock.method(AccountingJournal, 'create', async () => ({ id: 'store-credit-journal' }));
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => {
    postedLines = lines;
    return lines;
  });

  const accounting = createAccountingService();
  await accounting.postSaleJournal({
    id: 'store-credit-sale',
    userId: 'cashier-1',
    paymentMethod: 'store_credit',
    createdAt: new Date('2026-01-02T10:00:00.000Z'),
    subtotal: '100.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
    total: '100.00',
    storeCreditAmount: '100.00',
    items: []
  }, { LOCK: { UPDATE: 'UPDATE' } });

  assert.deepEqual(postedLines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'credit-liability', debit: '100.00', credit: '0.00' },
    { accountId: 'revenue-account', debit: '0.00', credit: '100.00' }
  ]);
});

test('POS sales return journal reverses revenue, tax, and restocked cost in balance', async (context) => {
  const accounts = [
    { id: 'cash-account', code: '1000', type: 'asset', active: true },
    { id: 'inventory-account', code: '1200', type: 'asset', active: true },
    { id: 'tax-account', code: '2100', type: 'liability', active: true },
    { id: 'revenue-account', code: '4000', type: 'revenue', active: true },
    { id: 'cogs-account', code: '5000', type: 'expense', active: true }
  ];
  let postedLines;
  context.mock.method(AccountingJournal, 'findOne', async () => null);
  context.mock.method(AccountingSetting, 'findByPk', async () => ({
    mappings: {
      salesRevenue: '4000',
      inventory: '1200',
      cogs: '5000',
      taxPayable: '2100',
      paymentMethods: { cash: '1000' }
    }
  }));
  context.mock.method(AccountingAccount, 'findAll', async ({ where }) => {
    const filter = where.code ?? where.id;
    const values = filter[Object.getOwnPropertySymbols(filter)[0]];
    return accounts.filter((account) => values.includes(where.code ? account.code : account.id));
  });
  context.mock.method(AccountingPeriod, 'findOne', async () => null);
  context.mock.method(AccountingJournal, 'create', async () => ({ id: 'return-journal-1' }));
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => {
    postedLines = lines;
    return lines;
  });

  const accounting = createAccountingService();
  const journal = await accounting.postSaleReturnJournal({
    id: 'return-1',
    saleId: 'sale-1',
    actorId: 'admin-1',
    refundPaymentMethod: 'cash',
    refundAmount: '110.00',
    revenueAmount: '100.00',
    taxAmount: '10.00',
    restockedCost: '60.00',
    createdAt: new Date('2026-01-03T10:00:00.000Z')
  }, { LOCK: { UPDATE: 'UPDATE' } });

  assert.equal(journal, 'return-journal-1');
  assert.equal(postedLines.reduce((sum, line) => sum + Math.round(Number(line.debit) * 100), 0), 17000);
  assert.equal(postedLines.reduce((sum, line) => sum + Math.round(Number(line.credit) * 100), 0), 17000);
  assert.deepEqual(postedLines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'revenue-account', debit: '100.00', credit: '0.00' },
    { accountId: 'tax-account', debit: '10.00', credit: '0.00' },
    { accountId: 'cash-account', debit: '0.00', credit: '110.00' },
    { accountId: 'inventory-account', debit: '60.00', credit: '0.00' },
    { accountId: 'cogs-account', debit: '0.00', credit: '60.00' }
  ]);
});

test('gift-card return journal credits liability and only pays the external tender remainder', async (context) => {
  const accounts = [
    { id: 'cash-account', code: '1000', type: 'asset', active: true },
    { id: 'gift-liability', code: '2200', type: 'liability', active: true },
    { id: 'tax-account', code: '2100', type: 'liability', active: true },
    { id: 'revenue-account', code: '4000', type: 'revenue', active: true },
    { id: 'inventory-account', code: '1200', type: 'asset', active: true },
    { id: 'cogs-account', code: '5000', type: 'expense', active: true }
  ];
  let postedLines;
  context.mock.method(AccountingJournal, 'findOne', async () => null);
  context.mock.method(AccountingSetting, 'findByPk', async () => ({
    mappings: {
      salesRevenue: '4000',
      inventory: '1200',
      cogs: '5000',
      taxPayable: '2100',
      giftCardsLiability: '2200',
      paymentMethods: { cash: '1000' }
    }
  }));
  context.mock.method(AccountingAccount, 'findAll', async ({ where }) => {
    const filter = where.code ?? where.id;
    const values = filter[Object.getOwnPropertySymbols(filter)[0]];
    return accounts.filter((account) => values.includes(where.code ? account.code : account.id));
  });
  context.mock.method(AccountingPeriod, 'findOne', async () => null);
  context.mock.method(AccountingJournal, 'create', async () => ({ id: 'gift-return-journal' }));
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => {
    postedLines = lines;
    return lines;
  });

  const accounting = createAccountingService();
  await accounting.postSaleReturnJournal({
    id: 'gift-return',
    saleId: 'sale-1',
    actorId: 'admin-1',
    refundPaymentMethod: 'cash',
    refundAmount: '100.00',
    giftCardRefundAmount: '40.00',
    revenueAmount: '100.00',
    taxAmount: '0.00',
    restockedCost: '0.00',
    createdAt: new Date('2026-01-03T10:00:00.000Z')
  }, { LOCK: { UPDATE: 'UPDATE' } });

  assert.deepEqual(postedLines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'revenue-account', debit: '100.00', credit: '0.00' },
    { accountId: 'cash-account', debit: '0.00', credit: '60.00' },
    { accountId: 'gift-liability', debit: '0.00', credit: '40.00' }
  ]);
});

test('marks successful payments done and processes a terminal sale idempotently', async () => {
  paymentFixture.result = { success: true, reference: 'payment-1' };
  const fixture = paymentFixture();
  assert.deepEqual(await fixture.service.process({ saleId: 'sale-1' }), {
    status: 'done',
    saleId: 'sale-1',
    reference: 'payment-1'
  });
  await fixture.service.process({ saleId: 'sale-1' });
  assert.equal(fixture.sale.status, 'done');
  assert.equal(fixture.getGatewayCalls(), 1);
  assert.equal(fixture.getRefundCount(), 0);
  assert.equal(fixture.getReceiptCount(), 1);
  assert.equal(fixture.getAccountingPostCount(), 0);
  assert.deepEqual(fixture.dispatchedSaleJournals, ['sale-1'], 'a repeated settle does not queue a second journal');
  assert.equal(fixture.getCompletedReservationCount(), 1);
});

test('creates WhatsApp and push outbox notifications atomically for payment status', async () => {
  paymentFixture.result = { success: true, reference: 'payment-2' };
  const fixture = paymentFixture('waiting', { whatsappOptIn: true, pushEnabled: true });
  await fixture.service.process({ saleId: 'sale-1' });
  assert.deepEqual(fixture.notifications.map(({ channel, recipient, userId }) => ({
    channel,
    recipient,
    userId
  })), [
    { channel: 'whatsapp', recipient: '+6281234567890', userId: undefined },
    { channel: 'push', recipient: undefined, userId: 'cashier-1' }
  ]);
  assert.equal(fixture.notifications[0].payload.status, 'done');
  assert.equal(fixture.notifications[1].payload.status, 'done');
});

test('settles valid Xendit callbacks once and rejects mismatched paid amounts', async () => {
  const fixture = paymentFixture('waiting', { whatsappOptIn: true, pushEnabled: true });
  await assert.rejects(() => fixture.service.processWebhook({
    saleId: 'sale-1',
    status: 'PAID',
    paidAmount: '9.99',
    currency: 'IDR'
  }), { code: 'PAYMENT_MISMATCH' });
  await assert.rejects(() => fixture.service.processWebhook({
    saleId: 'sale-1',
    status: 'PAID',
    paidAmount: '10.001',
    currency: 'IDR'
  }), { code: 'INVALID_PAYMENT_AMOUNT' });
  assert.equal(fixture.sale.status, 'waiting');

  const completed = await fixture.service.processWebhook({
    saleId: 'sale-1',
    status: 'PAID',
    paidAmount: '10.00',
    currency: 'IDR'
  });
  assert.deepEqual(completed, { status: 'done', saleId: 'sale-1' });
  await fixture.service.processWebhook({
    saleId: 'sale-1',
    status: 'PAID',
    paidAmount: '10.00',
    currency: 'IDR'
  });
  assert.equal(fixture.getReceiptCount(), 1);
  assert.equal(fixture.notifications.length, 2);
  assert.equal(fixture.getRefundCount(), 0);
});

test('marks declined payments failed and restores stock once', async () => {
  paymentFixture.result = { success: false, reason: 'declined' };
  const fixture = paymentFixture();
  await fixture.service.process({ saleId: 'sale-1' });
  await fixture.service.process({ saleId: 'sale-1' });
  assert.equal(fixture.sale.status, 'failed');
  assert.equal(fixture.sale.failureReason, 'declined');
  assert.equal(fixture.getRefundCount(), 1);
  assert.equal(fixture.getCompletedReservationCount(), 0);
  assert.equal(fixture.getGatewayCalls(), 1);
  assert.equal(fixture.getReceiptCount(), 1);
});

test('login preserves Sequelize user fields in the session and access-token subject', async (context) => {
  const userId = randomUUID();
  const user = User.build({
    id: userId,
    name: 'Cashier',
    email: 'cashier@example.com',
    passwordHash: 'test-password-hash',
    role: 'kasir',
    roleId: randomUUID(),
    active: true
  });
  const pipelineOperations = [];
  context.mock.method(UserRepository.prototype, 'findByEmail', async () => user);
  context.mock.method(UserRoleRepository.prototype, 'findById', async () => ({
    code: 'kasir',
    active: true
  }));
  context.mock.method(bcrypt, 'compare', async () => true);
  context.mock.method(redis, 'pipeline', () => {
    const operations = [];
    const pipeline = {
      set(...args) {
        operations.push(['set', ...args]);
        return pipeline;
      },
      sadd(...args) {
        operations.push(['sadd', ...args]);
        return pipeline;
      },
      expire(...args) {
        operations.push(['expire', ...args]);
        return pipeline;
      },
      async exec() {
        pipelineOperations.push(...operations);
        return [];
      }
    };
    return pipeline;
  });

  const session = await login({ email: user.email, password: 'irrelevant-to-mocked-compare' });

  assert.deepEqual(session.user, {
    id: userId,
    name: 'Cashier',
    email: 'cashier@example.com',
    role: 'kasir',
    active: true
  });
  assert.equal(jwt.decode(session.accessToken).sub, userId);
  assert.equal(
    pipelineOperations.some(
      ([operation, key, value]) => operation === 'set' && key.startsWith('session-user:') && value === userId
    ),
    true
  );
});

test('password login returns a one-time MFA challenge without issuing a session', async (context) => {
  const user = User.build({
    id: randomUUID(),
    name: 'Admin',
    email: 'admin@example.test',
    passwordHash: 'test-password-hash',
    role: 'admin',
    roleId: randomUUID(),
    active: true,
    mfaEnabled: true,
    mfaSecretEncrypted: 'encrypted-secret'
  });
  context.mock.method(UserRepository.prototype, 'findByEmail', async () => user);
  context.mock.method(UserRoleRepository.prototype, 'findById', async () => ({ code: 'admin', active: true }));
  context.mock.method(bcrypt, 'compare', async () => true);
  context.mock.method(redis, 'pipeline', () => {
    throw new Error('MFA challenge must not issue a session');
  });

  const result = await login({ email: user.email, password: 'valid-password' });
  const challenge = jwt.decode(result.challengeToken);

  assert.equal(result.mfaRequired, true);
  assert.equal(challenge.sub, user.id);
  assert.equal(challenge.typ, 'mfa-challenge');
  assert.equal(challenge.iss, 'retail-pos-mfa');
  assert.equal(challenge.exp - challenge.iat, 300);
  assert.equal('accessToken' in result, false);
});

test('MFA recovery codes complete a challenge once and cannot be reused', async (context) => {
  const user = User.build({
    id: randomUUID(),
    name: 'Admin',
    email: 'admin@example.test',
    role: 'admin',
    roleId: randomUUID(),
    active: true,
    mfaEnabled: true,
    mfaSecretEncrypted: encryptMfaSecret('test-totp-secret'),
    mfaLastCounter: null
  });
  const recoveryCode = 'ABCDEF-123456-7890AB-CDEF12';
  const expectedHash = hashMfaRecoveryCode(recoveryCode);
  let codeAvailable = true;
  const usedChallenges = new Set();
  context.mock.method(UserRepository.prototype, 'findById', async () => user);
  context.mock.method(UserRoleRepository.prototype, 'findById', async () => ({ code: 'admin', active: true }));
  context.mock.method(MfaRecoveryCodeRepository.prototype, 'consume', async (_userId, codeHash) => {
    if (codeHash !== expectedHash || !codeAvailable) return false;
    codeAvailable = false;
    return true;
  });
  context.mock.method(redis, 'set', async (key) => {
    if (usedChallenges.has(key)) return null;
    usedChallenges.add(key);
    return 'OK';
  });
  context.mock.method(redis, 'pipeline', () => {
    const pipeline = {
      set() { return pipeline; },
      sadd() { return pipeline; },
      expire() { return pipeline; },
      async exec() { return []; }
    };
    return pipeline;
  });
  const createChallenge = () => jwt.sign(
    { sub: user.id, typ: 'mfa-challenge' },
    config.JWT_ACCESS_SECRET,
    { expiresIn: '5m', jwtid: randomUUID(), issuer: 'retail-pos-mfa' }
  );

  const session = await completeMfaLogin({
    challengeToken: createChallenge(),
    code: recoveryCode.toLowerCase()
  });
  assert.equal(session.user.id, user.id);
  await assert.rejects(
    completeMfaLogin({ challengeToken: createChallenge(), code: recoveryCode }),
    { code: 'MFA_CODE_INVALID' }
  );
});

test('rotates opaque refresh tokens once and revokes a reused session', async (context) => {
  const user = { id: randomUUID(), name: 'Cashier', email: 'cashier@example.com', role: 'kasir', active: true };
  const sessionId = randomUUID();
  const originalToken = `${sessionId}.opaque-secret-for-test`;
  const digest = (token) => createHash('sha256').update(token).digest('hex');
  let currentDigest = digest(originalToken);
  const used = new Set();
  const keys = new Map([[`session-user:${sessionId}`, user.id]]);
  const sets = new Map();
  const evalMethod = async (_script, _keyCount, refreshKey, usedKey, oldDigest, nextDigest, ttl) => {
    assert.equal(refreshKey, `refresh:${sessionId}`);
    assert.equal(ttl, 2592000);
    if (currentDigest === oldDigest) {
      currentDigest = nextDigest;
      used.add(usedKey);
      return 1;
    }
    if (used.has(usedKey)) {
      currentDigest = null;
      return -1;
    }
    return 0;
  };
  const pipeline = () => {
    const operations = [];
    const queue = {
      set(...args) { operations.push(['set', ...args]); return queue; },
      sadd(...args) { operations.push(['sadd', ...args]); return queue; },
      expire(...args) { operations.push(['expire', ...args]); return queue; },
      srem(...args) { operations.push(['srem', ...args]); return queue; },
      del(...args) { operations.push(['del', ...args]); return queue; },
      async exec() {
        for (const [operation, ...args] of operations) {
          if (operation === 'set') keys.set(args[0], args[1]);
          if (operation === 'sadd') {
            const values = sets.get(args[0]) ?? new Set();
            values.add(args[1]);
            sets.set(args[0], values);
          }
          if (operation === 'srem') sets.get(args[0])?.delete(args[1]);
          if (operation === 'del') for (const key of args) keys.delete(key);
        }
        return [];
      }
    };
    return queue;
  };

  context.mock.method(redis, 'get', async (key) => keys.get(key) ?? null);
  context.mock.method(redis, 'eval', evalMethod);
  context.mock.method(redis, 'expire', async () => 1);
  context.mock.method(redis, 'smembers', async (key) => [...(sets.get(key) ?? [])]);
  context.mock.method(redis, 'pipeline', pipeline);
  context.mock.method(UserRepository.prototype, 'findById', async () => user);
  context.mock.method(UserRoleRepository.prototype, 'findById', async () => ({ code: 'kasir', active: true }));
  context.mock.method(UserRoleRepository.prototype, 'findActiveByCode', async () => ({ code: 'kasir', active: true }));

  const rotated = await refresh(originalToken);
  assert.notEqual(rotated.refreshToken, originalToken);
  assert.equal(rotated.user.id, user.id);
  assert.equal(rotated.user.name, user.name);
  assert.equal(jwt.decode(rotated.accessToken).sub, user.id);
  await assert.rejects(() => refresh(originalToken), (error) => error.code === 'REFRESH_TOKEN_REUSE');
  assert.equal(currentDigest, null);
  assert.equal(keys.has(`refresh:${sessionId}`), false);
});
