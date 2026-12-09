import test from 'node:test';
import assert from 'node:assert/strict';
import { createProductService } from '../src/services/product-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

test('product import preview checks existing SKUs without creating records', async () => {
  let queriedSkus;
  const service = createProductService({
    productRepository: {
      async findBySkus(skus) {
        queriedSkus = skus;
        return [{ id: 'existing-id', sku: 'SKU-2' }];
      }
    }
  });

  const result = await service.previewProductImport(['SKU-1', 'SKU-2', 'SKU-2']);

  assert.deepEqual(queriedSkus, ['SKU-1', 'SKU-2']);
  assert.deepEqual(result, { existingSkus: [{ id: 'existing-id', sku: 'SKU-2' }] });
});

test('product import preview schema bounds and validates the SKU batch', () => {
  assert.equal(requestSchemas.productImportPreview.validate({ skus: ['SKU-1'] }).error, undefined);
  assert.ok(requestSchemas.productImportPreview.validate({ skus: [] }).error);
  assert.ok(requestSchemas.productImportPreview.validate({ skus: [''] }).error);
});
