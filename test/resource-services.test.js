import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerService } from '../src/services/customer-service.js';
import { createEquipmentService } from '../src/services/equipment-service.js';
import { createProductService } from '../src/services/product-service.js';
import { createRawMaterialService } from '../src/services/raw-material-service.js';
import { createSalesmanService } from '../src/services/salesman-service.js';
import { createVendorService } from '../src/services/vendor-service.js';
import { Customer } from '../src/config/models.js';
import { CustomerRepository } from '../src/repositories/customer-repository.js';

test('raw material service uses the injected repository and allowlisted mappers', async () => {
  const calls = [];
  const stockAdjustments = [];
  const service = createRawMaterialService({
    db: { transaction: (callback) => callback({ id: 'transaction' }) },
    inventory: {
      adjustAtDefault: async (...args) => stockAdjustments.push(args)
    },
    rawMaterialRepository: {
      findPage: async (query) => query,
      findById: async () => ({ id: 'material-id', stock: 4, unitCost: '2.00' }),
      create: async (values) => (calls.push(['create', values]), values),
      update: async (_id, values) => (calls.push(['update', values]), values),
      deactivate: async () => null
    }
  });

  assert.deepEqual(await service.list({ page: 2 }), { page: 2 });
  assert.deepEqual(await service.create({ name: 'Beans', ignored: true }), { name: 'Beans' });
  assert.deepEqual(await service.update('material-id', { stock: 5, name: 'Beans', ignored: true }), { name: 'Beans' });
  assert.deepEqual(stockAdjustments, [[{
    itemType: 'raw-material', itemId: 'material-id', adjustment: 1,
    reason: 'Raw material stock adjustment', unitCost: '2.00'
  }, null, { id: 'transaction' }]]);
  await assert.rejects(service.deactivate('material-id'), {
    status: 404,
    code: 'RESOURCE_NOT_FOUND'
  });
  assert.deepEqual(calls, [
    ['create', { name: 'Beans' }],
    ['update', { name: 'Beans' }]
  ]);
});

test('equipment service maps writes and reports missing records', async () => {
  const calls = [];
  const service = createEquipmentService({
    equipmentRepository: {
      findPage: async (query) => query,
      create: async (values) => (calls.push(['create', values]), values),
      update: async (_id, values) => (calls.push(['update', values]), null),
      deactivate: async () => ({ active: false })
    }
  });

  assert.deepEqual(await service.create({ name: 'Machine', ignored: true }), { name: 'Machine' });
  await assert.rejects(service.update('equipment-id', { status: 'maintenance' }), {
    status: 404,
    code: 'RESOURCE_NOT_FOUND'
  });
  assert.deepEqual(await service.deactivate('equipment-id'), { active: false });
  assert.deepEqual(calls, [
    ['create', { name: 'Machine' }],
    ['update', { status: 'maintenance' }]
  ]);
});

test('customer service validates the assigned salesman within its transaction', async () => {
  const calls = [];
  const transaction = { id: 'transaction' };
  const created = { id: 'customer-id' };
  const repository = {
    findPage: async (query, requester) => ({ query, requester }),
    findActiveSalesman: async (id, tx) => (calls.push(['salesman', id, tx]), { id }),
    create: async (values, tx) => (calls.push(['create', values, tx]), created),
    findById: async (id) => ({ id, name: 'Customer' }),
    update: async () => null,
    deactivate: async () => null
  };
  const service = createCustomerService({
    customerRepository: repository,
    database: { transaction: (callback) => callback(transaction) }
  });

  test('customer loyalty history is limited to the authenticated customer and newest 100 ledger entries', async () => {
    const query = {};
    const customerRepository = {
      findByAccountId: async (userId) => ({ id: 'customer-id', userId, loyaltyPoints: 28, membershipTier: 'silver' })
    };
    const loyaltyTransactionModel = {
      findAll: async (options) => (Object.assign(query, options), [{ id: 'loyalty-transaction' }])
    };
    const service = createCustomerService({ customerRepository, loyaltyTransactionModel });

    assert.deepEqual(await service.getMyLoyaltyHistory('user-id'), {
      balance: 28,
      membershipTier: 'silver',
      transactions: [{ id: 'loyalty-transaction' }]
    });
    assert.deepEqual(query.where, { customerId: 'customer-id' });
    assert.deepEqual(query.attributes, ['id', 'transactionType', 'points', 'description', 'saleId', 'createdAt']);
    assert.deepEqual(query.order, [['createdAt', 'DESC'], ['id', 'DESC']]);
    assert.equal(query.limit, 100);
  });

  test('customer repository scopes salesman queries to assigned customers', async (t) => {
    let query;
    t.mock.method(Customer, 'findAndCountAll', async (options) => {
      query = options;
      return { rows: [], count: 0 };
    });
    const repository = new CustomerRepository();

    await repository.findPage(
      { page: 1, limit: 20, search: '' },
      { id: 'salesman-id', role: 'salesman' }
    );

    assert.equal(query.where.salesmanId, 'salesman-id');
    assert.deepEqual(query.limit, 20);
  });

  assert.deepEqual(await service.create({
    name: 'Customer',
    salesmanId: 'salesman-id',
    ignored: true
  }), { id: 'customer-id', name: 'Customer' });
  assert.deepEqual(calls, [
    ['salesman', 'salesman-id', transaction],
    ['create', { name: 'Customer', salesmanId: 'salesman-id' }, transaction]
  ]);
  await assert.rejects(service.update('customer-id', { name: 'Updated' }), {
    status: 404,
    code: 'RESOURCE_NOT_FOUND'
  });
});

test('customer service rejects an inactive assigned salesman before creating', async () => {
  let created = false;
  const service = createCustomerService({
    customerRepository: {
      findActiveSalesman: async () => null,
      create: async () => (created = true),
      findById: async () => null
    },
    database: { transaction: (callback) => callback({}) }
  });

  await assert.rejects(
    service.create({ name: 'Customer', salesmanId: 'inactive-id' }),
    { status: 400, code: 'INVALID_SALESMAN' }
  );
  assert.equal(created, false);
});

test('salesman service fixes the role and delegates to injected use cases', async () => {
  const calls = [];
  const service = createSalesmanService({
    salesmanRepository: {
      findPage: async (query) => ({ data: [], query }),
      findById: async (id) => ({ id })
    },
    createSalesmanUser: async (input) => (calls.push(['create', input]), input),
    updateSalesmanUser: async (id, input) => (calls.push(['update', id, input]), input),
    deactivateSalesmanUser: async (id) => (calls.push(['deactivate', id]), { active: false })
  });

  assert.deepEqual(await service.create({
    name: 'Salesman',
    email: 'salesman@example.test',
    password: 'secure-password',
    role: 'admin'
  }), {
    name: 'Salesman',
    email: 'salesman@example.test',
    password: 'secure-password',
    role: 'salesman'
  });
  assert.deepEqual(await service.update('salesman-id', { name: 'Updated', role: 'admin' }), {
    name: 'Updated'
  });
  assert.deepEqual(await service.deactivate('salesman-id'), { active: false });
  assert.deepEqual(calls, [
    ['create', {
      name: 'Salesman',
      email: 'salesman@example.test',
      password: 'secure-password',
      role: 'salesman'
    }],
    ['update', 'salesman-id', { name: 'Updated' }],
    ['deactivate', 'salesman-id']
  ]);
});

test('vendor service delegates writes to its injected repository', async () => {
  const calls = [];
  const service = createVendorService({
    vendorRepository: {
      findPage: async (query) => query,
      create: async (input) => input,
      update: async (_id, input) => (calls.push(input), input),
      deactivate: async () => null
    }
  });

  assert.deepEqual(await service.list({ page: 3 }), { page: 3 });
  assert.deepEqual(await service.create({ name: 'Vendor' }), { name: 'Vendor' });
  assert.deepEqual(await service.update('vendor-id', { active: false }), { active: false });
  await assert.rejects(service.deactivate('vendor-id'), {
    status: 404,
    code: 'RESOURCE_NOT_FOUND'
  });
  assert.deepEqual(calls, [{ active: false }]);
});

test('product service resolves active category and vendor references before writes', async () => {
  const service = createProductService({
    productRepository: {
      findActiveCategory: async (id) => id === 'category-id' ? { id, name: 'Minuman' } : null,
      findActiveVendor: async (id) => id === 'vendor-id' ? { id } : null,
      create: async (values) => values
    }
  });

  test('product service uses inventory availability for the requested POS warehouse', async () => {
    const product = {
      id: 'product-id',
      get: () => ({ id: 'product-id', name: 'Coffee', stock: 18 })
    };
    const service = createProductService({
      productRepository: {
        findPage: async () => ({ count: 1, rows: [product] })
      },
      inventory: {
        getPosAvailability: async (warehouseId, productIds) => {
          assert.equal(warehouseId, 'warehouse-id');
          assert.deepEqual(productIds, ['product-id']);
          return new Map([['product-id', 3]]);
        }
      }
    });

    const result = await service.listProducts({
      page: 1,
      limit: 20,
      warehouseId: 'warehouse-id'
    });

    assert.equal(result.data[0].stock, 3);
    assert.equal(result.pagination.total, 1);
  });

  assert.deepEqual(await service.createProduct({
    name: 'Coffee',
    category: 'Old name',
    categoryId: 'category-id',
    vendorId: 'vendor-id'
  }), {
    name: 'Coffee',
    category: 'Minuman',
    categoryId: 'category-id',
    vendorId: 'vendor-id'
  });
  await assert.rejects(service.createProduct({
    name: 'Coffee',
    category: 'Minuman',
    categoryId: 'inactive-category'
  }), { status: 400, code: 'INVALID_PRODUCT_CATEGORY' });
});
