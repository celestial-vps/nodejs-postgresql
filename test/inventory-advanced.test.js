import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryAdvancedService } from '../src/services/inventory-advanced-service.js';
import { InventoryBalance } from '../src/config/models.js';

test('scan lookup resolves a product and returns warehouse availability', async (t) => {
  const balances = t.mock.method(InventoryBalance, 'findAll', async () => [{
    warehouseId: 'warehouse-1', warehouseCode: 'WH1', warehouseName: 'Gudang Utama', onHand: '10.000', reserved: '2.000'
  }]);
  const service = createInventoryAdvancedService({
    db: { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } },
    models: {
      Product: { findOne: async () => ({
        id: 'product-1',
        sku: 'SKU-1',
        barcode: '899001',
        name: 'Kopi',
        unit: 'pcs',
        trackingMode: 'none',
        salePrice: '15000.00'
      }) },
      RawMaterial: { findOne: async () => null }
    }
  });

  const result = await service.lookupScanCode({ code: '899001', warehouseId: 'warehouse-1' });
  assert.equal(result.itemType, 'product');
  assert.equal(result.id, 'product-1');
  assert.deepEqual(result.availableByWarehouse.map((row) => row.available), [8]);
  assert.equal(balances.mock.calls[0].arguments[0].where.itemType, 'product');
});

test('transfer approval rejects self-approval and records a different approver', async () => {
  const order = {
    id: 'transfer-1',
    status: 'pending_approval',
    requestedBy: 'requester-1',
    async update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const service = createInventoryAdvancedService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    models: { InventoryTransferOrder: { findByPk: async () => order } }
  });

  await assert.rejects(
    service.decideTransferOrder(order.id, 'requester-1', 'approved'),
    { code: 'TRANSFER_SELF_APPROVAL' }
  );
  assert.equal(order.status, 'pending_approval');

  await service.decideTransferOrder(order.id, 'approver-1', 'approved', 'Stok cukup');
  assert.equal(order.status, 'approved');
  assert.equal(order.decisionBy, 'approver-1');
});

test('transfer dispatch and receipt each move stock through the transit location', async () => {
  const source = {
    id: 'source-location',
    warehouseId: 'warehouse-1',
    locationType: 'storage',
    active: true,
    warehouse: { active: true, code: 'WH1', name: 'Gudang 1' }
  };
  const destination = {
    id: 'destination-location',
    warehouseId: 'warehouse-2',
    locationType: 'storage',
    active: true,
    warehouse: { active: true, code: 'WH2', name: 'Gudang 2' }
  };
  const order = {
    id: 'transfer-2',
    status: 'approved',
    sourceLocationId: source.id,
    destinationLocationId: destination.id,
    items: [{
      itemType: 'product',
      productId: 'product-1',
      rawMaterialId: null,
      quantity: '2.000',
      serialNumbers: []
    }],
    async update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const movements = [];
  let transitLocation;
  const service = createInventoryAdvancedService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    inventory: {
      async transfer(input) { movements.push(input); }
    },
    idGenerator: () => 'transit-id',
    models: {
      InventoryTransferOrder: { findByPk: async () => order },
      InventoryLocation: {
        async findByPk(id) { return id === source.id ? source : destination; },
        async findOne() { return transitLocation ?? null; },
        async create(values) {
          transitLocation = { ...values, active: true };
          return transitLocation;
        }
      }
    }
  });

  await service.dispatchTransferOrder(order.id, 'dispatcher-1');
  assert.equal(order.status, 'dispatched');
  assert.equal(movements[0].fromLocationId, source.id);
  assert.equal(movements[0].toLocationId, transitLocation.id);

  await service.receiveTransferOrder(order.id, 'receiver-1');
  assert.equal(order.status, 'received');
  assert.equal(movements[1].fromLocationId, transitLocation.id);
  assert.equal(movements[1].toLocationId, destination.id);
});
