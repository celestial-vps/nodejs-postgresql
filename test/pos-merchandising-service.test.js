import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InventorySetting, InventoryWarehouse, PosBranchProductStatus, PosBranchProductStatusHistory, PosDisplayStock, PosMarkdownPolicy,
  PosQualityHold, Product, StoreBranch
} from '../src/config/models.js';
import { modelInstance } from './support/model-stubs.js';
import { createPosMerchandisingService } from '../src/services/pos-merchandising-service.js';
import { posMerchandisingSchemas } from '../src/dto/pos-merchandising-schemas.js';

const branchId = '00000000-0000-4000-8000-000000000010';
const productId = '00000000-0000-4000-8000-000000000011';
const warehouseId = '00000000-0000-4000-8000-000000000012';
const actor = { id: '00000000-0000-4000-8000-000000000013', role: 'admin' };

test('merchandising status DTO requires markdown price only for clearance', () => {
  assert.equal(posMerchandisingSchemas.productStatus.validate({
    status: 'hold',
    reason: 'Temporary recall review'
  }).error, undefined);
  assert.equal(posMerchandisingSchemas.productStatus.validate({
    status: 'clearance',
    markdownPrice: 75,
    reason: 'Season end'
  }).error, undefined);
  assert.ok(posMerchandisingSchemas.productStatus.validate({
    status: 'clearance',
    reason: 'Missing price'
  }).error);
  assert.ok(posMerchandisingSchemas.productStatus.validate({
    status: 'sellable',
    markdownPrice: 50,
    reason: 'Unexpected markdown'
  }).error);
});

test('display stock DTO defaults to display and accepts demo as a separate type', () => {
  const legacyInput = {
    branchId,
    productId,
    quantity: 2,
    note: 'Window fixture'
  };
  const legacy = posMerchandisingSchemas.displayStock.validate(legacyInput);
  assert.equal(legacy.error, undefined);
  assert.equal(legacy.value.stockType, 'display');
  assert.equal(posMerchandisingSchemas.displayStock.validate({
    ...legacyInput,
    stockType: 'demo'
  }).error, undefined);
  assert.ok(posMerchandisingSchemas.displayStock.validate({
    ...legacyInput,
    stockType: 'sample'
  }).error);
});

/** Active branch/product checks read models; the product price lookup asks for salePrice and costPrice. */
function stubActiveBranchAndProduct(t) {
  t.mock.method(StoreBranch, 'findAll', async () => [{ id: branchId }]);
  t.mock.method(Product, 'findAll', async ({ attributes }) => (
    attributes.includes('salePrice') ? [{ salePrice: '100.00', costPrice: '60.00' }] : [{ id: productId }]
  ));
}

test('branch status update checks markdown policy and writes immutable history in one transaction', async (t) => {
  const statements = [];
  let txCalls = 0;
  stubActiveBranchAndProduct(t);
  t.mock.method(PosMarkdownPolicy, 'findAll', async () => [{ maxMarkdownPercent: '30', minimumMarginPercent: '10' }]);
  t.mock.method(PosBranchProductStatus, 'findAll', async ({ lock, transaction }) => {
    assert.equal(lock, true);
    assert.deepEqual(transaction, { id: 'tx' });
    return [{ status: 'sellable', markdownPrice: null }];
  });
  const history = t.mock.method(PosBranchProductStatusHistory, 'create', async (values) => values);
  const statusUpserts = t.mock.method(PosBranchProductStatus, 'bulkCreate', async (rows) => rows);
  const db = {
    async transaction(callback) {
      txCalls += 1;
      return callback({ id: 'tx' });
    },
    async query(sql) {
      statements.push(sql);
      return [];
    }
  };
  const service = createPosMerchandisingService({ db, getUserBranchIds: async () => null });

  await assert.rejects(() => service.setProductStatus(branchId, productId, {
    status: 'clearance',
    markdownPrice: 60,
    reason: 'Clearance'
  }, actor), { code: 'MARKDOWN_POLICY_VIOLATION' });
  assert.equal(txCalls, 1);
  assert.equal(history.mock.callCount(), 0);

  const updated = await service.setProductStatus(branchId, productId, {
    status: 'clearance',
    markdownPrice: 80,
    reason: 'End-of-season markdown'
  }, actor);
  assert.equal(updated.status, 'clearance');
  assert.equal(txCalls, 2);
  assert.equal(history.mock.callCount(), 1);
  const [values, options] = history.mock.calls[0].arguments;
  assert.equal(values.previousStatus, 'sellable');
  assert.equal(values.newStatus, 'clearance');
  assert.deepEqual(options.transaction, { id: 'tx' });
  assert.ok(statements.some((sql) => sql.includes('pg_advisory_xact_lock')), 'the branch product is locked');
  assert.equal(statusUpserts.mock.callCount(), 1);
  const [[statusRow], statusOptions] = statusUpserts.mock.calls[0].arguments;
  assert.deepEqual([statusRow.status, statusRow.markdownPrice, statusRow.updatedBy], ['clearance', 80, actor.id]);
  assert.deepEqual(statusOptions.conflictAttributes, ['branchId', 'productId']);
  assert.deepEqual(statusOptions.transaction, { id: 'tx' });
});

test('display and demo quantities upsert and list independently while legacy writes default to display', async (t) => {
  stubActiveBranchAndProduct(t);
  const upserts = t.mock.method(PosDisplayStock, 'bulkCreate', async (rows) => rows);
  t.mock.method(PosDisplayStock, 'findOne', async ({ where }) => modelInstance({ ...where, quantity: '1.000' }));
  t.mock.method(PosDisplayStock, 'findAll', async () => [
    { productId, stockType: 'display', quantity: '2.000' },
    { productId, stockType: 'demo', quantity: '1.000' }
  ]);
  const service = createPosMerchandisingService({ db: { query: async () => [] }, getUserBranchIds: async () => null });

  const display = await service.setDisplayStock({ branchId, productId, quantity: 2, note: 'Display' }, actor);
  const demo = await service.setDisplayStock({
    branchId, productId, stockType: 'demo', quantity: 1, note: 'Demo unit'
  }, actor);
  assert.deepEqual([display.stockType, demo.stockType], ['display', 'demo']);
  assert.deepEqual(upserts.mock.calls.map((call) => call.arguments[0][0].stockType), ['display', 'demo']);
  assert.ok(upserts.mock.calls.every((call) => (
    call.arguments[1].conflictAttributes.join() === 'branchId,productId,stockType'
  )), 'one row per branch, product and stock type');

  const stock = await service.listDisplayStock(actor, branchId);
  assert.deepEqual(stock.map(({ stockType }) => stockType), ['display', 'demo']);
});

test('checkout rejects held and discontinued products while returning clearance prices', async (t) => {
  const defaultWarehouseId = '00000000-0000-4000-8000-000000000014';
  t.mock.method(InventorySetting, 'findOne', async () => ({ defaultWarehouseId }));
  const warehouseLookups = t.mock.method(InventoryWarehouse, 'findAll', async () => [{ branchId }]);
  let productStatus = { productId, sku: 'SKU-1', salePrice: '100.00', status: 'clearance', markdownPrice: '80.00' };
  t.mock.method(Product, 'findAll', async () => [productStatus]);
  t.mock.method(PosQualityHold, 'findAll', async () => []);
  const service = createPosMerchandisingService({ db: { query: async () => [] }, getUserBranchIds: async () => null });
  const statuses = await service.assertCheckoutProducts([productId], undefined, { id: 'tx' });
  assert.equal(warehouseLookups.mock.calls[0].arguments[0].where.id, defaultWarehouseId, 'falls back to the configured default warehouse');
  assert.equal(statuses.get(productId).markdownPrice, '80.00');

  productStatus = { productId, sku: 'SKU-1', status: 'hold' };
  await assert.rejects(() => service.assertCheckoutProducts([productId], warehouseId, { id: 'tx' }), {
    code: 'PRODUCT_NOT_SELLABLE'
  });
  assert.equal(warehouseLookups.mock.calls[1].arguments[0].where.id, warehouseId);
});
