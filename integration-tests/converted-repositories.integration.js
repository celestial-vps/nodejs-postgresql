// Runs repositories whose raw SQL was rewritten as Sequelize model calls against the real schema, so a wrong
// column, alias, include or lock option fails here instead of in production.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { Customer, CustomerAddress, MarketplaceOauthState, MarketplaceProviderConnection } from '../src/config/models.js';
import { CustomerSqlRepository } from '../src/repositories/customer-sql-repository.js';
import { DailyReportRepository } from '../src/repositories/daily-report-repository.js';
import { GlobalSearchRepository } from '../src/repositories/global-search-repository.js';
import { IntegrationStatusRepository } from '../src/repositories/integration-status-repository.js';
import { LayawayReminderRepository } from '../src/repositories/layaway-reminder-repository.js';
import { MarketplaceOauthRepository } from '../src/repositories/marketplace-oauth-repository.js';
import { createBranch, createProduct, createSale, createUser, createWarehouse, deleteFixtures } from './helpers.js';

const STORE_KEY = `IT-${randomUUID().slice(0, 8)}`;
let user; let customer;

const cleanup = async () => {
  await MarketplaceOauthState.destroy({ where: { storeKey: STORE_KEY } });
  await MarketplaceProviderConnection.destroy({ where: { storeKey: STORE_KEY } });
  if (customer) {
    await CustomerAddress.destroy({ where: { customerId: customer.id } });
    await sequelize.query('DELETE FROM customer_marketing_consent_events WHERE customer_id = :id', { replacements: { id: customer.id } });
    await sequelize.query('DELETE FROM customer_marketing_preferences WHERE customer_id = :id', { replacements: { id: customer.id } });
    await Customer.destroy({ where: { id: customer.id } });
  }
  await deleteFixtures();
};

before(async () => {
  await cleanup();
  user = await createUser('customer');
  customer = await Customer.create({ id: randomUUID(), name: 'IT Pelanggan', userId: user.id });
});
after(async () => { await cleanup(); await sequelize.close(); });

test('customer address book: create, update, delete and default hand-over', async () => {
  const repository = new CustomerSqlRepository();
  const base = { customerId: customer.id, recipientName: 'IT Penerima', phone: '0811', address: 'Jl. Uji 1', city: 'Bandung', province: null, postalCode: null, notes: null };
  await sequelize.transaction(async (transaction) => {
    assert.equal((await repository.createMyAddressCustomers({ customerId: customer.id }, transaction)).length, 1);
    await repository.createMyAddressInsertCustomerAddresses({ ...base, id: randomUUID(), label: 'Rumah', isDefault: true }, transaction);
  });
  const [office] = await repository.createMyAddressInsertCustomerAddresses({ ...base, id: randomUUID(), label: 'Kantor', isDefault: false });
  assert.equal(office.label, 'Kantor');
  assert.equal(office.isDefault, false);

  const [updated] = await repository.updateMyAddress({ city: 'Jakarta', notes: 'Lantai 2' }, { id: office.id, customerId: customer.id });
  assert.equal(updated.city, 'Jakarta');
  assert.equal(updated.recipientName, 'IT Penerima');
  assert.deepEqual(await repository.updateMyAddress({ city: 'X' }, { id: office.id, customerId: randomUUID() }), []);

  const home = (await repository.listMyAddresses({ customerId: customer.id })).find((row) => row.isDefault);
  await sequelize.transaction(async (transaction) => {
    const [deleted] = await repository.deleteMyAddressDeleteCustomerAddresses({ id: home.id, customerId: customer.id }, transaction);
    assert.deepEqual(deleted, { id: home.id, isDefault: true });
    await repository.deleteMyAddressUpdateCustomerAddresses({ customerId: customer.id }, transaction);
  });
  const remaining = await repository.listMyAddresses({ customerId: customer.id });
  assert.deepEqual(remaining.map((row) => [row.id, row.isDefault]), [[office.id, true]]);
  assert.deepEqual(await repository.deleteMyAddressDeleteCustomerAddresses({ id: home.id, customerId: customer.id }), []);
});

test('marketing preference upsert creates then overwrites one row per channel', async () => {
  const repository = new CustomerSqlRepository();
  await repository.statementInsertCustomerMarketingPreferences({ customerId: customer.id, channel: 'email', enabled: true });
  await repository.statementInsertCustomerMarketingPreferences({ customerId: customer.id, channel: 'email', enabled: false });
  const rows = await repository.getMyMarketingPreferencesCustomerMarketingPreferences({ customerId: customer.id });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].consent, false);
});

test('marketplace OAuth state is consumed once and connections keep their id on reconnect', async () => {
  const repository = new MarketplaceOauthRepository();
  const stateHash = randomUUID().replace(/-/g, '').padEnd(64, '0');
  await repository.beginInsertMarketplaceOauthStates({ stateHash, channel: 'shopee', storeKey: STORE_KEY, userId: user.id });
  const results = await Promise.all([1, 2].map(() => repository.completeDeleteMarketplaceOauthStates({ stateHash, channel: 'shopee' })));
  assert.deepEqual(results.map((rows) => rows.length).sort(), [0, 1]);
  assert.deepEqual(results.find((rows) => rows.length)[0], { storeKey: STORE_KEY, createdBy: user.id });

  const connect = (accessToken) => repository.completeInsertMarketplaceProviderConnections({
    id: randomUUID(), channel: 'shopee', storeKey: STORE_KEY, provider: 'shopee', storeId: 'S1', accessToken, refreshToken: null,
    expiresAt: null, refreshExpiresAt: null, scopes: ['orders'], connectedBy: user.id
  });
  await connect('cipher-1');
  const [first] = await MarketplaceProviderConnection.findAll({ where: { storeKey: STORE_KEY }, raw: true });
  await connect('cipher-2');
  const rows = await MarketplaceProviderConnection.findAll({ where: { storeKey: STORE_KEY }, raw: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, first.id);
  assert.equal(rows[0].accessTokenCiphertext, 'cipher-2');
  assert.deepEqual(rows[0].grantedScopes, ['orders']);

  assert.deepEqual(await repository.disconnect({ channel: 'shopee', storeKey: STORE_KEY }), [1]);
  assert.deepEqual(await repository.disconnect({ channel: 'shopee', storeKey: `${STORE_KEY}-none` }), [0]);
  const [credentials] = await repository.getCredentialsMarketplaceProviderConnections({ channel: 'shopee', storeKey: STORE_KEY });
  assert.equal(credentials.status, 'revoked');
  assert.equal(credentials.storeId, 'S1');
});

test('layaway reminder, daily report, integration counters and global search run against the schema', async () => {
  const branch = await createBranch();
  await createProduct();
  const due = await sequelize.transaction((transaction) => new LayawayReminderRepository().run({}, transaction));
  assert.ok(Array.isArray(due));
  assert.deepEqual(await new DailyReportRepository().listBranchClosures({ reportDate: '2026-12-31' }), []);
  assert.ok(branch);
  const counters = await new IntegrationStatusRepository().counters();
  for (const key of ['activeApiKeys', 'activeWebhooks', 'pendingDeliveries', 'webhookDeliveriesLastHour']) {
    assert.equal(typeof counters[key], 'number', key);
  }
  assert.match(counters.webhookHourlyAverage, /^\d+\.\d{2}$/);
  const found = await new GlobalSearchRepository().statement({ pattern: '%IT%' });
  assert.ok(found.some((row) => row.type === 'product'));
  assert.ok(found.every((row) => row.path.startsWith('/admin/')));
});

test('inventory availability, idempotency records and dashboard metrics run against the schema', async () => {
  const { InventoryAdvancedRepository } = await import('../src/repositories/inventory-advanced-repository.js');
  const { InventoryOperationRequestRepository } = await import('../src/repositories/inventory-operation-request-repository.js');
  const { InventoryRepository } = await import('../src/repositories/inventory-repository.js');
  const { InventoryBalance, InventoryLocation, InventoryOperationRequest } = await import('../src/config/models.js');
  const branchId = await createBranch();
  const warehouseId = await createWarehouse(branchId);
  const productId = await createProduct();
  const location = await InventoryLocation.create({ id: randomUUID(), warehouseId, code: `IT-${randomUUID().slice(0, 6)}`, name: 'IT Rak', locationType: 'storage' });
  try {
    await InventoryBalance.create({ itemType: 'product', productId, locationId: location.id, onHand: '10.500', reserved: '2.250', averageCost: '100.0000' });
    const available = await new InventoryAdvancedRepository().statement({ itemType: 'product', itemId: productId, warehouseId });
    assert.equal(available.length, 1);
    assert.equal(available[0].warehouseId, warehouseId);
    assert.equal(Number(available[0].available), 8.25);
    assert.deepEqual(await new InventoryAdvancedRepository().statement({ itemType: 'product', itemId: productId, warehouseId: randomUUID() }), []);

    const requests = new InventoryOperationRequestRepository();
    const key = { operation: 'stocktake', idempotencyKey: randomUUID() };
    await sequelize.transaction(async (transaction) => {
      assert.equal(await requests.claim({ ...key, requestHash: 'a'.repeat(64) }, transaction), true);
      assert.equal(await requests.claim({ ...key, requestHash: 'b'.repeat(64) }, transaction), false);
      const entityId = randomUUID();
      await requests.setEntity({ ...key, entityId }, transaction);
      assert.deepEqual(await requests.findForUpdate(key, transaction), { requestHash: 'a'.repeat(64), entityId });
    });
    await InventoryOperationRequest.destroy({ where: key });

    const inventory = new InventoryRepository();
    assert.deepEqual(await inventory.posAvailability({ productIds: [productId], locationId: location.id }), []);
    const [all] = await inventory.getOperationsMetrics({ branchIds: null });
    const [scoped] = await inventory.getOperationsMetrics({ branchIds: [branchId] });
    assert.equal(typeof all.pendingApprovals, 'number');
    assert.equal(Number(scoped.inventoryValue), 1050);
    assert.ok(Number(all.inventoryValue) >= 1050);
  } finally {
    await InventoryBalance.destroy({ where: { locationId: location.id } });
    await location.destroy();
    await sequelize.query('DELETE FROM inventory_warehouses WHERE id = :warehouseId', { replacements: { warehouseId } });
  }
});

test('inventory workflow queries (risk, picking, fulfillment, price variance, recall) run against the schema', async () => {
  const { InventoryWorkflowRepository } = await import('../src/repositories/inventory-workflow-repository.js');
  const repository = new InventoryWorkflowRepository();
  const branchId = await createBranch();
  const [risk] = await repository.cycleCountRisk({ locationId: randomUUID() });
  assert.deepEqual(risk, { stock_value: '0', movement_count: 0, expiry_quantity: '0' });
  assert.deepEqual(await repository.offset({ saleIds: [randomUUID()] }), []);
  assert.deepEqual(await repository.statementFulfillmentOrders({ slotId: randomUUID() }), [{ total: 0 }]);

  const cashier = await createUser('admin');
  const saleId = await createSale(cashier.id);
  const allIds = await repository.eligibleFulfillmentSaleIds({ branchIds: null, limit: 500, offset: 0 });
  assert.equal(typeof await repository.countEligibleFulfillmentSales({ branchIds: null }), 'number');
  assert.ok(Array.isArray(allIds));
  assert.deepEqual(await repository.eligibleFulfillmentSaleIds({ branchIds: [branchId], limit: 5, offset: 0 }), []);
  assert.equal(await repository.countEligibleFulfillmentSales({ branchIds: [branchId] }), 0);
  assert.ok(saleId);

  for (const filters of [{ from: '2026-01-01', to: '2026-12-31' }, { from: '2026-01-01', to: '2026-12-31', vendorId: randomUUID(), branchIds: [branchId] }]) {
    assert.deepEqual(await repository.offsetPurchaseOrderReceipts({ ...filters, limit: 10, offset: 0 }), filters.vendorId ? [] : await repository.offsetPurchaseOrderReceipts({ ...filters, limit: 10, offset: 0 }));
    const [summary] = await repository.offsetPurchaseOrderReceipts2(filters);
    assert.equal(typeof summary.lineCount, 'number');
  }
  for (const params of [{ type: 'all', branchIds: null }, { type: 'lot', branchIds: [branchId] }]) {
    const rows = await repository.nullInventoryLots({ search: '%IT%', limit: 10, offset: 0, ...params });
    assert.ok(Array.isArray(rows));
  }
});

test('marketplace operations: mappings, stock/price, payout rows, imported orders and sync jobs', async () => {
  const { MarketplaceOperationsRepository } = await import('../src/repositories/marketplace-operations-repository.js');
  const { MarketplaceImportedOrder, MarketplacePayoutRow, MarketplaceSkuMapping, MarketplaceSyncJob } = await import('../src/config/models.js');
  const repository = new MarketplaceOperationsRepository();
  const storeKey = `IT-${randomUUID().slice(0, 8)}`;
  const productId = await createProduct({ salePrice: 20000 });
  try {
    const mapping = { channel: 'shopee', storeKey, productId, externalSku: 'IT-EXT-1', externalVariantId: null, priceMode: 'markup', priceValue: 1000, commissionPercent: 10, safetyStock: 1, active: true };
    const [[first]] = await repository.saveMapping({ id: randomUUID(), ...mapping });
    const [[second]] = await repository.saveMapping({ id: randomUUID(), ...mapping, safetyStock: 2 });
    assert.equal(second.id, first.id, 'upsert keeps the mapping id');
    const [listed] = await repository.listMappings({ channel: 'shopee', storeKey });
    assert.equal(Number(listed.safetyStock), 2);
    assert.match(listed.productName, /^IT Produk/);
    assert.equal((await repository.prepareOrdersMarketplaceSkuMappings({ channel: 'shopee', storeKey, skus: ['IT-EXT-1'] })).length, 1);

    const [stock] = await repository.calculateChannelStock({ channel: 'shopee', storeKey, productId });
    assert.equal(Number(stock.reserved), 0);
    const [price] = await repository.calculateChannelPrice({ channel: 'shopee', storeKey, productId });
    assert.equal(Number(price.basePrice), 20000);
    await repository.syncStock({ channel: 'shopee', storeKey, productId });
    const [[product]] = await repository.publishListing({ productId });
    assert.equal(product.id, productId);
    assert.deepEqual(await repository.publishListing({ productId: randomUUID() }), [[]]);

    const order = { id: randomUUID(), channel: 'shopee', storeKey, externalOrderId: 'IT-ORD-1', status: 'paid', createdAt: new Date(), phoneHash: 'a'.repeat(64), total: 50000, lines: '[]', raw: '{}', suspectId: null, importSource: 'csv' };
    assert.deepEqual(await repository.statementInsertMarketplaceImportedOrders(order), [true]);
    assert.deepEqual(await repository.statementInsertMarketplaceImportedOrders({ ...order, id: randomUUID() }), [false]);
    const [suspect] = await repository.statementMarketplaceImportedOrders2({ phoneHash: order.phoneHash, total: 50000.004, fromDate: new Date(Date.now() - 60000), toDate: new Date(Date.now() + 60000) });
    assert.ok(suspect?.id);
    await repository.statementUpdateMarketplaceImportedOrders({ channel: 'shopee', storeKey, orderId: 'IT-ORD-1', status: 'shipped' });
    const [orders] = [await repository.listOrders({ channel: 'shopee', storeKey, limit: 10 })];
    assert.equal(orders[0].status, 'shipped');
    assert.deepEqual(orders[0].lines, []);

    await sequelize.transaction(async (transaction) => {
      const [[matched]] = await repository.statementMarketplaceImportedOrders({ channel: 'shopee', storeKey, orderId: 'IT-ORD-1' }, transaction);
      assert.equal(Number(matched.orderTotal), 50000);
      const payout = { id: randomUUID(), importId: randomUUID(), channel: 'shopee', storeKey, payoutId: 'P1', orderId: 'IT-ORD-1', saleId: null, gross: 50000, commission: 5000, shipping: 0, other: 0, net: 45000, currency: 'IDR', settledAt: null, status: 'matched', expected: 50000, variance: 0, raw: '{"a":"1"}' };
      await repository.currency({ id: payout.importId, channel: 'shopee', storeKey, sourceName: 'it.csv', count: 1, actorId: null }, transaction);
      const [inserted] = await repository.statementInsertMarketplacePayoutRows(payout, transaction);
      const [again] = await repository.statementInsertMarketplacePayoutRows({ ...payout, id: randomUUID() }, transaction);
      assert.equal(inserted.length, 1);
      assert.equal(again.length, 0);
      throw Object.assign(new Error('rollback'), { rollback: true });
    }).catch((error) => { if (!error.rollback) throw error; });
    assert.ok(Array.isArray(await repository.listPayoutRows({ channel: 'shopee', status: null, limit: 5 })));

    const [[job]] = await repository.statementInsertMarketplaceSyncJobs({ id: randomUUID(), channel: 'shopee', storeKey });
    assert.equal(job.status, 'idle');
    const [[rearmed]] = await repository.statementInsertMarketplaceSyncJobs({ id: randomUUID(), channel: 'shopee', storeKey });
    assert.equal(rearmed.id, job.id);
    await repository.runDueSyncJobsUpdateMarketplaceSyncJobs();
    const claimed = await repository.runDueSyncJobsUpdateMarketplaceSyncJobs2();
    assert.ok(claimed.some((row) => row.storeKey === storeKey));
    assert.equal((await MarketplaceSyncJob.findOne({ where: { storeKey }, raw: true })).status, 'running');
    await repository.statementUpdateMarketplaceSyncJobs2({ error: 'IT failure', channel: 'shopee', storeKey });
    await repository.statementUpdateMarketplaceSyncJobs({ cursor: 'c1', channel: 'shopee', storeKey });
    const done = await MarketplaceSyncJob.findOne({ where: { storeKey }, raw: true });
    assert.equal(done.status, 'idle');
    assert.equal(done.cursorValue, 'c1');
  } finally {
    await MarketplacePayoutRow.destroy({ where: { storeKey } });
    await MarketplaceSyncJob.destroy({ where: { storeKey } });
    await MarketplaceImportedOrder.destroy({ where: { storeKey } });
    await MarketplaceSkuMapping.destroy({ where: { storeKey } });
  }
});

test('inventory planning reports and forecast inputs run against the schema', async () => {
  const { inventoryPlanningService } = await import('../src/services/inventory-planning-service.js');
  const { InventoryPlanningRepository } = await import('../src/repositories/inventory-planning-repository.js');
  const repository = new InventoryPlanningRepository();
  const branchId = await createBranch();
  const warehouseId = await createWarehouse(branchId);
  try {
    for (const branchIds of [null, [branchId]]) {
      assert.ok(Array.isArray((await inventoryPlanningService.forecast({ search: 'IT', warehouseId: branchIds ? warehouseId : undefined }, branchIds)).data));
      assert.ok(Array.isArray((await inventoryPlanningService.supplierScorecards({ search: 'IT' }, branchIds)).data));
      assert.ok(Array.isArray((await inventoryPlanningService.auditReport({ from: '2026-01-01', to: '2026-12-31', eventType: 'sale', search: 'IT' }, branchIds)).data));
      assert.ok(Array.isArray((await inventoryPlanningService.auditReport({ from: '2026-01-01', to: '2026-12-31' }, branchIds)).data));
      assert.ok(Array.isArray((await inventoryPlanningService.stockAgeing({ search: 'IT' }, branchIds)).data));
      assert.ok(await inventoryPlanningService.capacityReport({}, branchIds));
      assert.ok(await inventoryPlanningService.branchReplenishmentRecommendations({}, branchIds));
    }
    assert.deepEqual(await repository.createDraftPurchaseOrdersFromForecastInventoryBalances({ warehouseIds: [warehouseId] }), []);
    assert.deepEqual(await repository.createDraftPurchaseOrdersFromForecast({ warehouseIds: [warehouseId] }), []);
    assert.deepEqual(await repository.createDraftPurchaseOrdersFromForecastInventoryMovements({ warehouseIds: [warehouseId] }), []);
  } finally {
    await sequelize.query('DELETE FROM inventory_warehouses WHERE id = :warehouseId', { replacements: { warehouseId } });
  }
});
