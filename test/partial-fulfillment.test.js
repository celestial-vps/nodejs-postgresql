import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryWorkflowService } from '../src/services/inventory-workflow-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

function setup({ previouslyShipped = [] } = {}) {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const order = {
    id: 'fulfillment-1',
    saleId: 'sale-1',
    fulfillmentType: 'delivery',
    status: 'packed',
    update: async function update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  let savedLines = [];
  const service = createInventoryWorkflowService({
    db: { transaction: (callback) => callback(transaction) },
    idGenerator: (() => {
      let nextId = 0;
      return () => `id-${++nextId}`;
    })(),
    models: {
      FulfillmentOrder: { findByPk: async () => order },
      FulfillmentShipment: {
        create: async (values) => values
      },
      FulfillmentShipmentLine: {
        findAll: async () => previouslyShipped,
        bulkCreate: async (values) => { savedLines = values; }
      },
      SaleItem: {
        findAll: async () => [{ id: 'sale-item-1', saleId: 'sale-1', quantity: '5.000' }]
      }
    }
  });
  return { service, order, get savedLines() { return savedLines; } };
}

test('a shipment can dispatch only part of the order quantity', async () => {
  const harness = setup();
  await harness.service.createFulfillmentShipment('fulfillment-1', {
    carrier: 'Courier',
    trackingNumber: 'TRACK-1',
    items: [{ saleItemId: 'sale-item-1', quantity: '2' }]
  }, 'admin-1');

  assert.equal(harness.order.status, 'partially_shipped');
  assert.equal(harness.savedLines[0].quantity, '2.000');
});

test('shipment creation rejects quantities beyond the remaining sale item quantity', async () => {
  const harness = setup({ previouslyShipped: [{ saleItemId: 'sale-item-1', quantity: '4.000' }] });
  await assert.rejects(harness.service.createFulfillmentShipment('fulfillment-1', {
    carrier: 'Courier',
    trackingNumber: 'TRACK-2',
    items: [{ saleItemId: 'sale-item-1', quantity: '2' }]
  }, 'admin-1'), { code: 'SHIPMENT_QUANTITY_EXCEEDED' });
});

test('shipment request schema requires tracking and unique sale item lines', () => {
  const request = {
    carrier: 'Courier',
    trackingNumber: 'TRACK-1',
    items: [{
      saleItemId: '00000000-0000-4000-8000-000000000001',
      quantity: '2'
    }]
  };
  assert.equal(requestSchemas.inventoryFulfillmentShipmentCreate.validate(request).error, undefined);
  assert.ok(requestSchemas.inventoryFulfillmentShipmentCreate.validate({
    ...request,
    items: [...request.items, ...request.items]
  }).error);
  assert.ok(requestSchemas.inventoryFulfillmentShipmentCreate.validate({
    ...request,
    trackingNumber: ''
  }).error);
});
