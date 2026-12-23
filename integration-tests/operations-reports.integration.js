import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createBranch, createUser, createWarehouse, deleteFixtures, grantBranch, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const storeOps = await startApp('/store-operations', '../src/routes/store-operations-routes.js');
const integrations = await startApp('/integrations', '../src/routes/integration-routes.js');
let admin; let scopedAdmin; let branchA; let branchB; let warehouseA; let warehouseB;
const isoDay = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

const createEquipment = async (branchId, { status = 'active', active = true } = {}) => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO equipment(id,name,category,purchase_cost,serial_number,branch_id,status,active,created_at,updated_at)
    VALUES (:id,:name,'Pendingin',0,:serial,:branchId,:status,:active,now(),now())`,
  { replacements: { id, name: `IT Alat ${id.slice(0, 6)}`, serial: `SN-${id.slice(0, 6)}`, branchId, status, active } });
  return id;
};
const logMaintenance = (equipmentId, warehouseId, nextServiceDate, cost = 100000) => sequelize.query(
  `INSERT INTO equipment_maintenance_logs(id,equipment_id,warehouse_id,service_date,next_service_date,maintenance_type,service_provider,cost,created_at,updated_at)
   VALUES (gen_random_uuid(),:equipmentId,:warehouseId,:serviceDate,:nextServiceDate,'scheduled','Teknisi',:cost,now(),now())`,
  { replacements: { equipmentId, warehouseId, serviceDate: isoDay(-200), nextServiceDate, cost } }
);
const logWaste = (warehouseId, occurredAt, category, quantity, estimatedCost) => sequelize.query(
  `INSERT INTO store_waste_entries(id,warehouse_id,category,item_name,quantity,unit,estimated_cost,occurred_at,created_at,updated_at)
   VALUES (gen_random_uuid(),:warehouseId,:category,'Roti',:quantity,'pcs',:estimatedCost,:occurredAt,now(),now())`,
  { replacements: { warehouseId, category, quantity, estimatedCost, occurredAt } }
);
const cleanup = async () => {
  await truncate('equipment_maintenance_logs', 'store_waste_entries');
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  scopedAdmin = await createUser('admin');
  branchA = await createBranch();
  branchB = await createBranch();
  warehouseA = await createWarehouse(branchA);
  warehouseB = await createWarehouse(branchB);
  await grantBranch(scopedAdmin.id, branchB);
});
after(async () => {
  await cleanup();
  await storeOps.close();
  await integrations.close();
  await sequelize.close();
});

test('maintenance backlog lists due services of active equipment within the window and branch scope', async () => {
  const fridge = await createEquipment(branchA);
  const freezer = await createEquipment(branchB);
  const disposed = await createEquipment(branchA, { status: 'disposed' });
  await logMaintenance(fridge, warehouseA, isoDay(-3), 150000);
  await logMaintenance(freezer, warehouseB, isoDay(10), 50000);
  await logMaintenance(fridge, warehouseA, isoDay(200));
  await logMaintenance(disposed, warehouseA, isoDay(-1));

  const all = await storeOps.call('GET', '/store-operations/maintenance-backlog', { user: admin });
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.data.rows.map((row) => [row.equipmentId, row.daysOverdue]), [[fridge, 3], [freezer, -10]]);
  assert.deepEqual(all.body.data.summary, { total: 2, overdue: 1, upcoming: 1, estimatedCost: 200000 });
  assert.match(all.body.data.rows[0].warehouseName, /^IT Gudang/);
  assert.match(all.body.data.rows[0].branchName, /^IT Cabang/);
  assert.match(all.body.data.rows[0].serialNumber, /^SN-/);
  assert.equal(all.body.data.rows[0].dueDate, isoDay(-3));
  assert.equal(all.body.data.rows[0].maintenanceType, 'scheduled');

  const windowed = await storeOps.call('GET', `/store-operations/maintenance-backlog?from=${isoDay(0)}&to=${isoDay(30)}`, { user: admin });
  assert.deepEqual(windowed.body.data.rows.map((row) => row.equipmentId), [freezer]);
  const scoped = await storeOps.call('GET', '/store-operations/maintenance-backlog', { user: scopedAdmin });
  assert.equal(scoped.status, 200);
  assert.deepEqual(scoped.body.data.rows.map((row) => row.equipmentId), [freezer]);
});

test('waste summary groups entries by month, category and branch within the period and branch scope', async () => {
  await logWaste(warehouseA, '2026-11-03', 'expired', 2, 10000);
  await logWaste(warehouseA, '2026-11-20', 'expired', 3, 15000);
  await logWaste(warehouseA, '2026-11-21', 'damaged', 1, 5000);
  await logWaste(warehouseB, '2026-12-01', 'expired', 4, 8000);
  await logWaste(warehouseB, '2027-01-01', 'expired', 9, 9000);

  const all = await storeOps.call('GET', '/store-operations/sustainability/waste-summary?from=2026-11-01&to=2026-12-31', { user: admin });
  assert.equal(all.status, 200);
  assert.equal(all.body.data.from, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(all.body.data.rows.map((row) => [row.month, row.category, row.entryCount, Number(row.quantity), Number(row.estimatedCost)]),
    [['2026-12', 'expired', 1, 4, 8000], ['2026-11', 'damaged', 1, 1, 5000], ['2026-11', 'expired', 2, 5, 25000]]);
  assert.deepEqual(all.body.data.summary, { entryCount: 4, quantity: 10, estimatedCost: 38000 });
  const scoped = await storeOps.call('GET', '/store-operations/sustainability/waste-summary?from=2026-11-01&to=2026-12-31', { user: scopedAdmin });
  assert.equal(scoped.status, 200);
  assert.deepEqual(scoped.body.data.rows.map((row) => row.month), ['2026-12']);
  assert.equal((await storeOps.call('GET', '/store-operations/sustainability/waste-summary?from=2026-12-31&to=2026-11-01', { user: admin })).status, 400);
});

test('integration status reports counters and configuration without failing on an empty store', async () => {
  const status = await integrations.call('GET', '/integrations/status', { user: admin });
  assert.equal(status.status, 200);
  for (const key of ['activeApiKeys', 'activeWebhooks', 'pendingDeliveries', 'scheduledMarketplaceImports', 'failedMarketplaceImports', 'marketplaceOrdersAwaitingReview', 'webhookDeliveriesLastHour']) {
    assert.equal(typeof status.body.data[key], 'number', key);
  }
  assert.equal(status.body.data.webhookVolumeAnomaly, false);
  assert.equal(typeof status.body.data.marketplace.enabled, 'boolean');
  assert.equal(typeof status.body.data.courier.enabled, 'boolean');
  assert.equal((await integrations.call('GET', '/integrations/status', { user: await createUser('kasir') })).status, 403);
});
