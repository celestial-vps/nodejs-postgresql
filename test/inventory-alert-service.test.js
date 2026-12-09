import test from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryAlertService } from '../src/services/inventory-alert-service.js';

function fixture({ onHand = 2, reorderPoint = 3 } = {}) {
  const notifications = [];
  const service = createInventoryAlertService({
    warehouseModel: { async findByPk() { return { id: 'warehouse-1', branchId: 'branch-1' }; } },
    balanceModel: { async findOne() { return { onHand }; } },
    reorderSettingModel: { async findOne() { return { reorderPoint }; } },
    branchAccessModel: { async findAll() { return [{ userId: 'staff-1' }]; } },
    userModel: {
      async findAll({ where }) {
        if (where.role === 'admin') return [{ id: 'admin-1' }];
        return [{ id: 'staff-1' }, { id: 'admin-1' }];
      }
    },
    notificationModel: {
      async create(values) { notifications.push(values); }
    }
  });
  return { service, notifications };
}

const request = {
  saleId: 'sale-1',
  items: [{ productId: 'product-1', quantity: 2 }],
  productsById: new Map([['product-1', { id: 'product-1', name: 'Kopi', sku: 'KOPI-1', minStock: 1 }]]),
  warehouseId: 'warehouse-1',
  locationId: 'location-1',
  transaction: {}
};

test('notifies branch users and admins when POS stock crosses its reorder point', async () => {
  const { service, notifications } = fixture();
  const result = await service.notifyPosSaleLowStock(request);
  assert.equal(result.length, 1);
  assert.deepEqual(notifications.map((notification) => notification.userId), ['staff-1', 'admin-1']);
  assert.equal(notifications[0].category, 'stock');
  assert.equal(notifications[0].data.items[0].onHand, 2);
});

test('does not send repeated low-stock alerts when stock was already below the threshold', async () => {
  const { service, notifications } = fixture({ onHand: 1, reorderPoint: 3 });
  const result = await service.notifyPosSaleLowStock(request);
  assert.deepEqual(result, []);
  assert.equal(notifications.length, 0);
});
