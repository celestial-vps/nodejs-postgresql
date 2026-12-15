import { Router } from 'express';
import {
  createVendor,
  deactivateVendor,
  linkVendorPortalAccount,
  listVendors,
  updateVendor
} from '../controllers/vendor-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import * as vendorProductPriceController from '../controllers/vendor-product-price-controller.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.post('/q', validate(requestSchemas.resourceList), listVendors);
router.post('/', validate(requestSchemas.vendorCreate), createVendor);
router.get('/:id/product-prices', validateUuidParam, vendorProductPriceController.list);
router.put('/:id/product-prices', validateUuidParam, validate(requestSchemas.vendorProductPrice), vendorProductPriceController.upsert);
router.patch('/:id', validateUuidParam, validate(requestSchemas.vendorUpdate), updateVendor);
router.patch('/:id/portal-access', validateUuidParam, validate(requestSchemas.supplierPortalAccess), linkVendorPortalAccount);
router.delete('/:id', validateUuidParam, deactivateVendor);

export default router;
