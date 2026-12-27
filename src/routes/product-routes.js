import { Router } from 'express';
import {
  changeStock,
  create,
  createBarcodeAlias,
  deactivate,
  deactivateBarcodeAlias,
  get,
  list,
  listDataQuality,
  listBarcodeAliases,
  lookup,
  previewImport,
  searchByImage,
  update,
  uploadImage
} from '../controllers/product-controller.js';
import { authenticate, authorize, optionalAuthenticate } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { uploadProductImage } from '../middleware/upload-product-image.js';
import { uploadProductSearchImage } from '../middleware/upload-product-search-image.js';
import { requestSchemas } from '../dto/request-schemas.js';
import * as unitConversionController from '../controllers/product-unit-conversion-controller.js';

const router = Router();

router.param('id', validateUuidParam);
router.get('/', optionalAuthenticate, validateQuery(requestSchemas.productList), list);
router.get('/lookup', optionalAuthenticate, validateQuery(requestSchemas.productLookup), lookup);
router.post('/search-by-image', optionalAuthenticate, uploadProductSearchImage, searchByImage);
router.get('/data-quality', authenticate, authorize('admin'), validateQuery(requestSchemas.productDataQualityList), listDataQuality);
router.post('/import-preview', authenticate, authorize('admin'), validate(requestSchemas.productImportPreview), previewImport);
router.get('/:id/barcode-aliases', authenticate, authorize('admin'), listBarcodeAliases);
router.get('/:id/unit-conversions', authenticate, authorize('admin'), unitConversionController.list);
router.post('/:id/unit-conversions', authenticate, authorize('admin'), validate(requestSchemas.productUnitConversionCreate), unitConversionController.create);
router.delete('/:id/unit-conversions/:conversionId', authenticate, authorize('admin'), validate(requestSchemas.productUnitConversionParams, 'params'), unitConversionController.deactivate);
router.post('/:id/barcode-aliases', authenticate, authorize('admin'), validate(requestSchemas.productBarcodeAliasCreate), createBarcodeAlias);
router.delete('/:id/barcode-aliases/:aliasId', authenticate, authorize('admin'), validate(requestSchemas.productBarcodeAliasParams, 'params'), deactivateBarcodeAlias);
router.get('/:id', optionalAuthenticate, get);
router.post('/', authenticate, authorize('admin'), validate(requestSchemas.productCreate), create);
router.patch('/:id', authenticate, authorize('admin'), validate(requestSchemas.productUpdate), update);
router.post('/:id/image', authenticate, authorize('admin'), uploadProductImage, uploadImage);
router.delete('/:id', authenticate, authorize('admin'), deactivate);
router.patch('/:id/stock', authenticate, authorize('admin'), validate(requestSchemas.stockAdjustment), changeStock);

export default router;
