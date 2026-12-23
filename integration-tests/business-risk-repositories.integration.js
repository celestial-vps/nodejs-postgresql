// Runs the business-risk repository (raw SQL rewritten as model calls) and service against the migrated schema.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { InventoryBalance, InventoryLocation, Product, Sale, SaleItem } from '../src/config/models.js';
import { BusinessRiskRepository } from '../src/repositories/business-risk-repository.js';
import { createBusinessRiskService } from '../src/services/business-risk-service.js';
import { createBranch, createProduct, createSale, createUser, createVendor, createWarehouse, deleteFixtures } from './helpers.js';

const locationIds = [];
const riskIds = [];

after(async () => {
  if (riskIds.length) {
    await sequelize.query('DELETE FROM business_risk_register_events WHERE risk_id IN (:riskIds)', { replacements: { riskIds } });
    await sequelize.query('DELETE FROM business_risk_registers WHERE id IN (:riskIds)', { replacements: { riskIds } });
  }
  if (locationIds.length) {
    await sequelize.query('DELETE FROM inventory_balances WHERE location_id IN (:locationIds)', { replacements: { locationIds } });
    await sequelize.query('DELETE FROM inventory_locations WHERE id IN (:locationIds)', { replacements: { locationIds } });
  }
  await deleteFixtures();
  await sequelize.close();
});

async function stock(warehouseId, productId, onHand, reserved) {
  const location = await InventoryLocation.create({ id: randomUUID(), warehouseId, code: `IT-${randomUUID().slice(0, 6)}`, name: 'IT Rak', locationType: 'storage' });
  locationIds.push(location.id);
  await InventoryBalance.create({ itemType: 'product', productId, locationId: location.id, onHand, reserved, averageCost: '100.0000' });
}

test('business-risk repository: dependency map and closure simulations', async () => {
  const repository = new BusinessRiskRepository();
  const service = createBusinessRiskService();
  const user = await createUser('admin');
  const [branchA, branchB] = [await createBranch(), await createBranch()];
  const [warehouseA, warehouseB] = [await createWarehouse(branchA), await createWarehouse(branchB)];
  const vendorId = await createVendor();
  const productId = await createProduct();
  await Product.update({ vendorId }, { where: { id: productId } });
  await stock(warehouseA, productId, '10.000', '2.000');
  await stock(warehouseB, productId, '3.000', '1.000');
  const saleId = await createSale(user.id, 50000);
  await Sale.update({ warehouseId: warehouseA }, { where: { id: saleId } });
  await SaleItem.create({ saleId, productId, productName: 'IT Produk', sku: 'IT-X', unitPrice: 10000, costPrice: 1000, quantity: 5, lineTotal: 50000 });
  const scope = { branchIds: [branchA, branchB] };

  const branches = await repository.dependencyMapStoreBranches(scope);
  assert.deepEqual(branches.find((row) => row.id === branchA),
    { id: branchA, code: `IT-${branchA.slice(0, 8)}`, name: `IT Cabang ${branchA.slice(0, 8)}`, warehouses: 1, products: 1, revenue90d: '50000.00', stockValue: '1000.00' });
  assert.equal(branches[0].id, branchA, 'highest revenue first');

  const warehouses = await repository.dependencyMapInventoryWarehouses(scope);
  const warehouse = warehouses.find((row) => row.id === warehouseA);
  assert.deepEqual([warehouse.branchId, warehouse.products, warehouse.stockValue, warehouse.reservedValue], [branchA, 1, '1000.00', '200.00']);

  const [supplier] = await repository.dependencyMapVendors({ branchIds: [branchA] });
  assert.deepEqual(supplier, { id: vendorId, name: `IT Vendor ${vendorId.slice(0, 8)}`, products: 1, revenue90d: '50000.00', stockValue: '1000.00' });
  assert.ok((await repository.dependencyMapVendors({ branchIds: [randomUUID()] })).every((row) => row.id !== vendorId), 'vendors without scoped activity are left out');

  assert.deepEqual(await repository.dependencyMapSales({ branchIds: [branchA] }), [{ channel: 'in_store', transactions: 1, revenue90d: '50000.00' }]);

  const closure = await service.simulateWarehouseClosure(warehouseA, scope.branchIds);
  assert.deepEqual([closure.affectedSkuCount, closure.affectedStockValue, closure.potentiallyUncoveredSkuCount], [1, 1000, 1]);
  assert.deepEqual(closure.items[0], {
    productId, sku: `IT-${productId.slice(0, 8)}`, name: `IT Produk ${productId.slice(0, 8)}`,
    totalAffectedSkus: 1, totalAffectedStockValue: '1000.00', totalUncoveredSkus: 1,
    closedWarehouseStock: '10.000', affectedStockValue: '1000.00', alternateWarehouseStock: '2.000',
    soldAtWarehouse90d: '5', potentialUncoveredUnits: '3.000'
  });

  const impact = await service.simulateBranchClosure(branchA, { reroutePct: 40, recipientBranchIds: [branchB] }, scope.branchIds);
  assert.deepEqual([impact.revenue90d, impact.costOfGoods90d, impact.transactions90d, impact.stockValue, impact.projectedRevenueRetained90d],
    [50000, 5000, 1, 1000, 20000]);
  assert.deepEqual(impact.recipientBranches.map(({ id, warehouses: count, availableStockValue }) => ({ id, count, availableStockValue })),
    [{ id: branchB, count: 1, availableStockValue: '300.00' }]);
});

test('business-risk repository: register, update and history', async () => {
  const service = createBusinessRiskService();
  const user = await createUser('admin', { name: 'IT Pemilik Risiko' });
  const branchId = await createBranch();
  const risk = await service.createRisk({ branchId, title: 'IT Risiko', category: 'branch', severity: 2, likelihood: 3,
    ownerUserId: user.id, mitigation: 'Cadangan', status: 'open', reviewDueAt: '2020-01-01' }, user.id, [branchId]);
  riskIds.push(risk.id);

  const updated = await service.updateRisk(risk.id, { severity: 4, reason: 'naik' }, user.id, [branchId]);
  assert.deepEqual([updated.severity, updated.likelihood, updated.title, updated.previous.severity], [4, 3, 'IT Risiko', 2], 'only given fields change');
  await assert.rejects(service.updateRisk(risk.id, { severity: 1 }, user.id, [randomUUID()]), { code: 'BUSINESS_RISK_NOT_FOUND' });

  const listed = (await service.listRisks([branchId])).find((row) => row.id === risk.id);
  assert.deepEqual([listed.riskScore, listed.overdue, listed.ownerName, listed.branchCode], [12, true, 'IT Pemilik Risiko', `IT-${branchId.slice(0, 8)}`]);

  const history = await service.riskHistory(risk.id, [branchId]);
  assert.deepEqual(history.map((event) => [event.action, event.changedByName]), [['updated', 'IT Pemilik Risiko'], ['created', 'IT Pemilik Risiko']]);
  assert.equal(history[0].snapshot.severity, 4, 'the snapshot is stored as JSON, not as a JSON string');
});
