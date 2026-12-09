import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryPlanningService } from '../src/services/inventory-planning-service.js';

function harness({
  onHand = 10,
  reserved = 0,
  reservationStatus = 'backordered',
  expiresAt = null,
  clock = () => new Date('2025-01-01T00:00:00.000Z'),
  reservationTtlHours = 24
} = {}) {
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
    expiresAt,
    serialNumbers: [],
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
      findByPk: async () => reservation,
      findAll: async () => [reservation]
    },
    InventoryWarehouse: {},
    Product: { findByPk: async () => ({ id: 'item-1', active: true }) },
    RawMaterial: {}
  };
  const db = { transaction: (callback) => callback(transaction) };
  const service = createInventoryPlanningService({
    db,
    models,
    idGenerator: () => 'reservation-created',
    reservationTtlHours,
    clock
  });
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

test('forecast rows expose item cost so purchasing can build a priced draft order', async () => {
  const service = createInventoryPlanningService({
    db: {
      async query(sql) {
        assert.match(sql, /cost_price/);
        return [{
          total: 1,
          itemType: 'product',
          itemId: 'item-1',
          item_name: 'Coffee',
          sku: 'COF-1',
          unit: 'unit',
          warehouseId: 'warehouse-1',
          warehouseName: 'Main',
          onHand: '2.000',
          reserved: '0.000',
          available: '2.000',
          soldQuantity: '10.000',
          averageDailyDemand: '1.000',
          targetStock: '21.000',
          suggestedQuantity: '19.000',
          unitCost: '3500.25'
        }];
      }
    }
  });
  const result = await service.forecast({});
  assert.equal(result.data[0].unitCost, 3500.25);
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

test('new reservations receive the configured expiry time', async () => {
  const now = new Date('2025-01-01T00:00:00.000Z');
  const { service } = harness({ clock: () => now, reservationTtlHours: 12 });

  const result = await service.createReservation({
    itemType: 'product',
    itemId: 'item-1',
    locationId: 'location-1',
    quantity: '3'
  }, 'actor-1');

  assert.equal(result.expiresAt.toISOString(), '2025-01-01T12:00:00.000Z');
});

test('expired reservations release held stock and transition to expired', async () => {
  const { service, balance, reservation } = harness({
    onHand: 10,
    reserved: 3,
    reservationStatus: 'reserved',
    expiresAt: new Date('2024-12-31T23:59:00.000Z')
  });

  const expired = await service.expireReservations(new Date('2025-01-01T00:00:00.000Z'));

  assert.deepEqual(expired, ['reservation-1']);
  assert.equal(reservation.status, 'expired');
  assert.equal(reservation.expiredAt.toISOString(), '2025-01-01T00:00:00.000Z');
  assert.equal(balance.reserved, '0.000');
});

test('eligible backorders are allocated automatically in queue order', async () => {
  const { service, balance, reservation } = harness({ onHand: 6, reserved: 0 });

  const result = await service.allocateAvailableBackorders();

  assert.deepEqual(result, { allocated: ['reservation-1'], blockedByStock: false });
  assert.equal(reservation.status, 'reserved');
  assert.equal(balance.reserved, '3.000');
});
