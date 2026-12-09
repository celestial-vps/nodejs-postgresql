import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryWorkflowService } from '../src/services/inventory-workflow-service.js';
import { createInventoryService } from '../src/services/inventory-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';
import {
  InventoryBalance,
  InventoryEvent,
  InventoryLocation,
  InventoryLot,
  Product
} from '../src/config/models.js';

test('purchase order receipt preserves partial status when line quantities are updated', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const line = {
    id: 'line-1',
    itemType: 'raw-material',
    rawMaterialId: 'material-1',
    orderedQuantity: '5.000',
    receivedQuantity: '1.000',
    unitCost: '4.00',
    update: async function update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const order = {
    id: 'order-1',
    vendorId: 'vendor-1',
    warehouseId: 'warehouse-1',
    status: 'partially_received',
    supplierPaymentTermDays: 30,
    items: [line],
    update: async function update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const inventoryReceipts = [];
  const operationRequests = new Map();
  let receiptRecord;
  let persistedReceiptLines = [];
  let accountingReceipt;
  const service = createInventoryWorkflowService({
    db: {
      transaction: (callback) => callback(transaction),
      async query(sql, { replacements }) {
        const key = `${replacements.operation}:${replacements.idempotencyKey}`;
        if (sql.includes('INSERT INTO inventory_operation_requests')) {
          if (operationRequests.has(key)) return [];
          operationRequests.set(key, { requestHash: replacements.requestHash, entityId: null });
          return [{ idempotencyKey: replacements.idempotencyKey }];
        }
        if (sql.includes('SELECT request_hash')) return [operationRequests.get(key)].filter(Boolean);
        if (sql.includes('UPDATE inventory_operation_requests')) {
          operationRequests.get(key).entityId = replacements.entityId;
          return [];
        }
        throw new Error('Unexpected inventory idempotency query');
      }
    },
    idGenerator: (() => {
      let id = 0;
      return () => `generated-${++id}`;
    })(),
    inventory: {
      receive: async (...args) => inventoryReceipts.push(args)
    },
    accountingPoster: async (receipt) => { accountingReceipt = receipt; },
    models: {
      PurchaseOrder: { findByPk: async () => order },
      PurchaseOrderReceipt: {
        create: async (values) => {
          receiptRecord = values;
          return values;
        },
        findByPk: async () => receiptRecord
      },
      PurchaseOrderReceiptLine: { bulkCreate: async (values) => { persistedReceiptLines = values; } },
      InventoryQualityInspection: {
        create: async (values) => values,
        findOne: async () => ({ status: 'pending' })
      },
      InventoryQualityInspectionLine: { bulkCreate: async () => [] },
      InventoryWarehouse: { findByPk: async () => ({ id: 'warehouse-1', code: 'WH1', name: 'Warehouse', active: true }) },
      InventoryLocation: {
        findOne: async () => ({ id: 'quarantine-1', active: true, warehouseId: 'warehouse-1', locationType: 'quarantine' })
      }
    }
  });

  const input = {
    idempotencyKey: '00000000-0000-4000-8000-000000000099',
    locationId: 'location-1',
    receivedDate: '2026-01-02',
    landedCostAmount: '5.00',
    lines: [{ purchaseOrderLineId: 'line-1', quantity: '2' }]
  };
  const result = await service.receivePurchaseOrder('order-1', input, 'actor-1');
  const replay = await service.receivePurchaseOrder('order-1', input, 'actor-1');

  assert.equal(result.order.status, 'partially_received');
  assert.equal(line.receivedQuantity, '3.000');
  assert.equal(inventoryReceipts.length, 1);
  assert.equal(inventoryReceipts[0][0].locationId, 'quarantine-1');
  assert.equal(result.inspection.status, 'pending');
  assert.equal(persistedReceiptLines[0].baseUnitCost, '4.00');
  assert.equal(persistedReceiptLines[0].landedCostAmount, '5.00');
  assert.equal(persistedReceiptLines[0].unitCost, '6.5000');
  assert.equal(inventoryReceipts[0][0].lines[0].unitCost, '6.5000');
  assert.equal(accountingReceipt.total, '13.00');
  assert.equal(accountingReceipt.dueDate, '2026-02-01');
  assert.equal(replay.receipt.id, result.receipt.id);
  assert.equal(inventoryReceipts.length, 1);
});

test('purchase order schema accepts product or raw-material items and rejects duplicates', () => {
  const base = {
    vendorId: '00000000-0000-4000-8000-000000000001',
    warehouseId: '00000000-0000-4000-8000-000000000002',
    items: [{
      itemType: 'product',
      itemId: '00000000-0000-4000-8000-000000000003',
      orderedQuantity: '2',
      unitCost: '10.00'
    }]
  };
  assert.equal(requestSchemas.inventoryPurchaseOrderCreate.validate(base).error, undefined);
  assert.ok(requestSchemas.inventoryPurchaseOrderCreate.validate({
    ...base,
    items: [...base.items, ...base.items]
  }).error);
});

test('purchase order receipt accepts an optional due date for its supplier bill', () => {
  const receipt = {
    lines: [{
      purchaseOrderLineId: '00000000-0000-4000-8000-000000000003',
      quantity: '1'
    }]
  };
  assert.equal(requestSchemas.inventoryPurchaseOrderReceive.validate(receipt).error, undefined);
  assert.equal(requestSchemas.inventoryPurchaseOrderReceive.validate({
    ...receipt,
    dueDate: 'not-a-date'
  }).error?.details[0].path[0], 'dueDate');
});

test('cycle count stocktake link must be a UUID when supplied', () => {
  const schema = requestSchemas.inventoryStocktakeCreate;
  const base = {
    locationId: '00000000-0000-4000-8000-000000000001',
    countDate: '2026-01-01',
    lines: [{
      itemType: 'product',
      itemId: '00000000-0000-4000-8000-000000000002',
      countedQuantity: 0
    }]
  };
  assert.equal(schema.validate(base).error, undefined);
  assert.ok(schema.validate({ ...base, cycleCountTaskId: 'not-a-uuid' }).error);
});

test('eligible fulfillment sales exclude transactions that already have an order', async () => {
  const statements = [];
  const service = createInventoryWorkflowService({
    db: {
      query: async (sql) => {
        statements.push(sql);
        return sql.includes('SELECT s.id')
          ? [{ id: 'sale-1' }]
          : [{ total: 1 }];
      }
    },
    models: {
      Sale: { findAll: async () => [{ id: 'sale-1', status: 'done' }] },
      SaleItem: {}
    }
  });

  const result = await service.eligibleFulfillmentSales({ page: 1, limit: 20 });

  assert.equal(result.pagination.total, 1);
  assert.deepEqual(result.data, [{ id: 'sale-1', status: 'done' }]);
  assert.ok(statements.every((sql) => sql.includes('NOT EXISTS')));
});

test('inventory transfer blocks stock from a recalled lot', async (t) => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const balance = {
    onHand: '5.000',
    reserved: '0.000',
    averageCost: '3.0000',
    reload: async () => balance
  };
  t.mock.method(InventoryLocation, 'findByPk', async (id) => ({
    id,
    active: true,
    warehouse: { active: true }
  }));
  t.mock.method(Product, 'findByPk', async () => ({
    id: 'product-1',
    name: 'Product',
    active: true,
    trackingMode: 'batch_expiry'
  }));
  t.mock.method(InventoryBalance, 'findOrCreate', async () => [balance, false]);
  t.mock.method(InventoryEvent, 'create', async (values) => ({ id: 'event-1', ...values }));
  t.mock.method(InventoryLot, 'findAll', async () => [{
    id: 'lot-1',
    lotNumber: 'RECALL-1',
    expiryDate: null,
    onHand: '5.000',
    isOnHold: true
  }]);

  const service = createInventoryService({
    db: { transaction: (callback) => callback(transaction) },
    accountingPoster: async () => null
  });

  await assert.rejects(service.transfer({
    fromLocationId: 'location-1',
    toLocationId: 'location-2',
    lines: [{
      itemType: 'product',
      itemId: 'product-1',
      quantity: '2'
    }]
  }, 'actor-1'), {
    code: 'RECALLED_STOCK_BLOCKED'
  });
});
