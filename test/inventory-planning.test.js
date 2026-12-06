import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryPlanningService } from '../src/services/inventory-planning-service.js';

function harness({ onHand = 10, reserved = 0, reservationStatus = 'backordered' } = {}) {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const balance = {
    onHand: String(onHand),
    reserved: String(reserved),
    reload: async () => balance,
    update: async (values) => {
      Object.assign(balance, values);
      return balance;
    }
  };
  const reservation = {
    id: 'reservation-1',
    itemType: 'product',
    productId: 'item-1',
    rawMaterialId: null,
    locationId: 'location-1',
    quantity: '3.000',
    status: reservationStatus,
    update: async (values) => {
      Object.assign(reservation, values);
      return reservation;
    }
  };
  const models = {
    InventoryBalance: {
      findOrCreate: async () => [balance]
    },
    InventoryLocation: {
      findByPk: async () => ({ id: 'location-1', active: true, warehouse: { active: true } })
    },
    InventoryPutawayTask: {},
    InventoryReservation: {
      create: async (values) => ({ ...values }),
      findByPk: async () => reservation
    },
    InventoryWarehouse: {},
    Product: { findByPk: async () => ({ id: 'item-1', active: true }) },
    RawMaterial: {}
  };
  const db = { transaction: (callback) => callback(transaction) };
  const service = createInventoryPlanningService({ db, models, idGenerator: () => 'reservation-created' });
  return { service, balance, reservation, transaction };
}

test('reservation captures available stock and does not change on-hand quantity', async () => {
  const { service, balance } = harness({ onHand: 10, reserved: 2 });

  const result = await service.createReservation({
    itemType: 'product',
    itemId: 'item-1',
    locationId: 'location-1',
    quantity: '3'
  }, 'actor-1');

  assert.equal(result.status, 'reserved');
  assert.equal(result.quantity, '3.000');
  assert.equal(balance.onHand, '10');
  assert.equal(balance.reserved, '5.000');
});

test('insufficient stock creates a backorder without reserving any quantity', async () => {
  const { service, balance } = harness({ onHand: 4, reserved: 2 });

  const result = await service.createReservation({
    itemType: 'product',
    itemId: 'item-1',
    locationId: 'location-1',
    quantity: '3'
  }, 'actor-1');

  assert.equal(result.status, 'backordered');
  assert.equal(balance.reserved, '2');
});

test('backorders require enough available stock before allocation and can then be released', async () => {
  const { service, balance, reservation } = harness({ onHand: 6, reserved: 0 });

  await service.allocateReservation('reservation-1');
  assert.equal(reservation.status, 'reserved');
  assert.equal(balance.reserved, '3.000');

  await service.releaseReservation('reservation-1');
  assert.equal(reservation.status, 'released');
  assert.equal(balance.reserved, '0.000');
});

test('backorder allocation fails when available quantity is still insufficient', async () => {
  const { service } = harness({ onHand: 2, reserved: 0 });

  await assert.rejects(
    service.allocateReservation('reservation-1'),
    (error) => error.code === 'INSUFFICIENT_AVAILABLE_STOCK'
  );
});
