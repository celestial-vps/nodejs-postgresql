import assert from 'node:assert/strict';
import test from 'node:test';
import { createProductService } from '../src/services/product-service.js';

function createHarness({
  product = { id: 'product-1', barcode: 'MAIN-1' },
  primaryBarcode = null,
  activeAlias = null
} = {}) {
  const aliases = [];
  const service = createProductService({
    productRepository: {
      findById: async () => product,
      findByPrimaryBarcode: async () => primaryBarcode
    },
    barcodeAliasModel: {
      findAll: async () => aliases.filter((alias) => alias.active),
      findOne: async () => activeAlias ?? aliases.find((alias) => alias.active) ?? null,
      create: async (values) => {
        const alias = {
          id: `alias-${aliases.length + 1}`,
          ...values,
          active: true,
          update: async (changes) => Object.assign(alias, changes)
        };
        aliases.push(alias);
        return alias;
      }
    }
  });
  return { service, aliases };
}

test('creates an alternative barcode and records the actor', async () => {
  const harness = createHarness();
  const alias = await harness.service.createProductBarcodeAlias(
    'product-1',
    { barcode: 'ALT-1', label: 'Old package' },
    'user-1'
  );

  assert.equal(alias.barcode, 'ALT-1');
  assert.equal(alias.label, 'Old package');
  assert.equal(alias.createdBy, 'user-1');
});

test('rejects the product primary barcode as its own alias', async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.createProductBarcodeAlias('product-1', { barcode: 'MAIN-1' }),
    { code: 'DUPLICATE_PRODUCT_BARCODE' }
  );
});

test('rejects a barcode already used as another product primary barcode', async () => {
  const harness = createHarness({ primaryBarcode: { id: 'product-2', barcode: 'ALT-2' } });
  await assert.rejects(
    harness.service.createProductBarcodeAlias('product-1', { barcode: 'ALT-2' }),
    { code: 'DUPLICATE_PRODUCT_BARCODE' }
  );
});

test('rejects a barcode already registered as an active alias', async () => {
  const harness = createHarness({ activeAlias: { id: 'alias-existing', barcode: 'ALT-4' } });
  await assert.rejects(
    harness.service.createProductBarcodeAlias('product-1', { barcode: 'ALT-4' }),
    { code: 'DUPLICATE_PRODUCT_BARCODE' }
  );
});

test('deactivates an alias without deleting its record', async () => {
  const harness = createHarness();
  const alias = await harness.service.createProductBarcodeAlias('product-1', { barcode: 'ALT-3' });
  await harness.service.deactivateProductBarcodeAlias('product-1', alias.id);

  assert.equal(harness.aliases[0].active, false);
});
