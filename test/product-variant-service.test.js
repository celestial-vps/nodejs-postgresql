import assert from 'node:assert/strict';
import test from 'node:test';
import { createProductService } from '../src/services/product-service.js';

function productService(parent) {
  let created;
  const service = createProductService({
    productRepository: {
      findById: async () => parent,
      create: async (values) => { created = values; return values; },
      findActiveCategory: async () => null,
      findActiveVendor: async () => null,
      findBySkus: async () => [],
      findByPrimaryBarcode: async () => null
    }
  });
  return { service, get created() { return created; } };
}

test('product variants store their own SKU attributes and inventory record', async () => {
  const harness = productService({ id: 'parent-1', active: true, parentProductId: null });
  await harness.service.createProduct({
    name: 'Kaos Hitam M',
    sku: 'TSHIRT-BLK-M',
    category: 'Pakaian',
    parentProductId: 'parent-1',
    variantAttributes: { warna: 'Hitam', ukuran: 'M' },
    salePrice: '100000.00',
    costPrice: '50000.00',
    stock: 0,
    minStock: 0,
    unit: 'pcs'
  });

  assert.equal(harness.created.parentProductId, 'parent-1');
  assert.deepEqual(harness.created.variantAttributes, { warna: 'Hitam', ukuran: 'M' });
});

test('nested product variant parents are rejected', async () => {
  const harness = productService({ id: 'parent-2', active: true, parentProductId: 'parent-1' });
  await assert.rejects(harness.service.createProduct({
    name: 'Kaos Hitam L',
    sku: 'TSHIRT-BLK-L',
    category: 'Pakaian',
    parentProductId: 'parent-2',
    variantAttributes: { warna: 'Hitam', ukuran: 'L' },
    salePrice: '100000.00',
    costPrice: '50000.00',
    stock: 0,
    minStock: 0,
    unit: 'pcs'
  }), { code: 'INVALID_PRODUCT_VARIANT_PARENT' });
});
