import test from 'node:test';
import assert from 'node:assert/strict';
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

test('branch status update checks markdown policy and writes immutable history in one transaction', async () => {
  const statements = [];
  let txCalls = 0;
  const db = {
    async transaction(callback) {
      txCalls += 1;
      return callback({ id: 'tx' });
    },
    async query(sql, options = {}) {
      statements.push(sql);
      if (sql.includes('FROM store_branches')) return [{ id: branchId }];
      if (sql.includes('FROM products WHERE id = :productId AND active')) return [{ id: productId }];
      if (sql.includes('SELECT sale_price')) return [{ salePrice: '100.00', costPrice: '60.00' }];
      if (sql.includes('FROM pos_markdown_policies')) return [{ maxMarkdownPercent: '30', minimumMarginPercent: '10' }];
      if (sql.includes('FROM pos_branch_product_status')) return [{ status: 'sellable', markdownPrice: null }];
      if (sql.includes('INSERT INTO pos_branch_product_status_history')) return [];
      if (sql.includes('INSERT INTO pos_branch_product_status')) return [];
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
  assert.equal(statements.some((sql) => sql.includes('INSERT INTO pos_branch_product_status_history')), false);

  const updated = await service.setProductStatus(branchId, productId, {
    status: 'clearance',
    markdownPrice: 80,
    reason: 'End-of-season markdown'
  }, actor);
  assert.equal(updated.status, 'clearance');
  assert.equal(txCalls, 2);
  assert.equal(statements.some((sql) => sql.includes('INSERT INTO pos_branch_product_status_history')), true);
});

test('display and demo quantities upsert and list independently while legacy writes default to display', async () => {
  const writes = [];
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('FROM store_branches')) return [{ id: branchId }];
      if (sql.includes('FROM products WHERE id = :productId AND active')) return [{ id: productId }];
      if (sql.includes('INSERT INTO pos_display_stock')) {
        writes.push({ sql, stockType: options.replacements.stockType });
        return [{ stockType: options.replacements.stockType }];
      }
      if (sql.includes('FROM pos_display_stock')) {
        return [
          { productId, stockType: 'display', quantity: '2.000' },
          { productId, stockType: 'demo', quantity: '1.000' }
        ];
      }
      return [];
    }
  };
  const service = createPosMerchandisingService({ db, getUserBranchIds: async () => null });

  await service.setDisplayStock({ branchId, productId, quantity: 2, note: 'Display' }, actor);
  await service.setDisplayStock({
    branchId, productId, stockType: 'demo', quantity: 1, note: 'Demo unit'
  }, actor);
  assert.deepEqual(writes.map((write) => write.stockType), ['display', 'demo']);
  assert.ok(writes.every(({ sql }) => sql.includes('ON CONFLICT (branch_id, product_id, stock_type)')));

  const stock = await service.listDisplayStock(actor, branchId);
  assert.deepEqual(stock.map(({ stockType }) => stockType), ['display', 'demo']);
});

test('checkout rejects held and discontinued products while returning clearance prices', async () => {
  let defaultWarehouseQueryValue;
  const db = {
    async query(sql, options = {}) {
      if (sql.includes('FROM inventory_warehouses')) {
        defaultWarehouseQueryValue = options.replacements.warehouseId;
        return [{ branchId }];
      }
      if (sql.includes('SELECT pg_advisory_xact_lock')) return [];
      if (sql.includes('FROM products p')) return [{
        branchId,
        productId,
        sku: 'SKU-1',
        salePrice: '100.00',
        status: 'clearance',
        markdownPrice: '80.00',
        qualityHeld: false
      }];
      return [];
    }
  };
  const service = createPosMerchandisingService({ db, getUserBranchIds: async () => null });
  const statuses = await service.assertCheckoutProducts([productId], undefined, { id: 'tx' });
  assert.equal(defaultWarehouseQueryValue, null);
  assert.equal(statuses.get(productId).markdownPrice, '80.00');

  db.query = async (sql) => {
    if (sql.includes('FROM inventory_warehouses')) return [{ branchId }];
    if (sql.includes('FROM products p')) return [{
      branchId, productId, sku: 'SKU-1', status: 'hold', qualityHeld: false
    }];
    return [];
  };
  await assert.rejects(() => service.assertCheckoutProducts([productId], warehouseId, { id: 'tx' }), {
    code: 'PRODUCT_NOT_SELLABLE'
  });
});
