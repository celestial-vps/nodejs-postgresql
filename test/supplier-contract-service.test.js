import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupplierContractService } from '../src/services/supplier-contract-service.js';
import { createInventoryWorkflowService } from '../src/services/inventory-workflow-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

const transaction = { LOCK: { UPDATE: 'UPDATE' } };

test('supplier contract draft stores price rows and payment terms', async () => {
  const saved = [];
  const models = {
    Vendor: { findByPk: async () => ({ id: 'vendor-1', active: true }) },
    Product: { findAll: async () => [] },
    RawMaterial: { findAll: async () => [{ id: 'material-1', active: true }] },
    SupplierContract: {
      create: async (values) => {
        const row = { ...values, get: () => ({ ...values }) };
        saved.push(row);
        return row;
      },
      findByPk: async () => saved[0]
    },
    SupplierContractLine: {
      bulkCreate: async (values) => { saved.push(...values); }
    }
  };
  const service = createSupplierContractService({
    db: { transaction: (callback) => callback(transaction) },
    models,
    idGenerator: (() => {
      let id = 0;
      return () => `id-${++id}`;
    })()
  });

  const contract = await service.create({
    vendorId: 'vendor-1',
    contractNumber: 'CTR-2026-01',
    title: 'Coffee supply',
    startDate: '2026-12-01',
    endDate: '2027-11-30',
    paymentTermDays: 30,
    items: [{ itemType: 'raw-material', itemId: 'material-1', unitCost: '120.00' }]
  }, 'admin-1');

  assert.equal(contract.status, 'draft');
  assert.equal(contract.paymentTermDays, 30);
  assert.equal(saved[1].rawMaterialId, 'material-1');
  assert.equal(saved[1].unitCost, '120.00');
});

test('overlapping active supplier contracts cannot be activated', async () => {
  let updated = false;
  const contract = {
    id: 'contract-1',
    vendorId: 'vendor-1',
    status: 'draft',
    startDate: '2026-12-01',
    endDate: '2027-11-30',
    update: async () => { updated = true; }
  };
  const service = createSupplierContractService({
    db: { transaction: (callback) => callback(transaction) },
    models: {
      Vendor: { findByPk: async () => ({ id: 'vendor-1', active: true }) },
      SupplierContract: {
        findByPk: async () => contract,
        findOne: async () => ({ id: 'contract-existing' })
      },
      SupplierContractLine: { count: async () => 1 }
    },
    today: () => '2026-12-08'
  });

  await assert.rejects(service.setStatus('contract-1', 'active'), {
    code: 'SUPPLIER_CONTRACT_PERIOD_OVERLAP'
  });
  assert.equal(updated, false);
});

test('purchase order cannot override the active contract price for a contracted item', async () => {
  const service = createInventoryWorkflowService({
    db: { transaction: (callback) => callback(transaction) },
    models: {
      Vendor: { findByPk: async () => ({ id: 'vendor-1', active: true }) },
      InventoryWarehouse: { findByPk: async () => ({ id: 'warehouse-1', active: true }) },
      SupplierContract: {
        findOne: async () => ({
          id: 'contract-1',
          paymentTermDays: 30,
          items: [{ itemType: 'raw-material', rawMaterialId: 'material-1', unitCost: '100.00' }]
        })
      },
      SupplierContractLine: {},
      RawMaterial: { findAll: async () => [{ id: 'material-1', active: true }] }
    }
  });

  await assert.rejects(service.createPurchaseOrder({
    vendorId: 'vendor-1',
    warehouseId: 'warehouse-1',
    items: [{ itemType: 'raw-material', itemId: 'material-1', orderedQuantity: '2', unitCost: '110' }]
  }, 'admin-1'), { code: 'SUPPLIER_CONTRACT_PRICE_MISMATCH' });
});

test('supplier contract schema rejects duplicate item prices and invalid periods', () => {
  const contract = {
    vendorId: '00000000-0000-4000-8000-000000000001',
    contractNumber: 'CTR-01',
    title: 'Annual supply',
    startDate: '2026-12-01',
    endDate: '2027-11-30',
    paymentTermDays: 30,
    items: [{
      itemType: 'raw-material',
      itemId: '00000000-0000-4000-8000-000000000002',
      unitCost: '100.00'
    }]
  };
  assert.equal(requestSchemas.supplierContractCreate.validate(contract).error, undefined);
  assert.ok(requestSchemas.supplierContractCreate.validate({
    ...contract,
    items: [...contract.items, ...contract.items]
  }).error);
  assert.ok(requestSchemas.supplierContractCreate.validate({
    ...contract,
    startDate: '2027-12-01'
  }).error);
});
