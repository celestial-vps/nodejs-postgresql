import { Router } from 'express';
import {
  createSalesman,
  deactivateSalesman,
  listSalesmen,
  removeSalesmanImage,
  uploadSalesmanImage,
  updateSalesman
} from '../controllers/salesman-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { uploadProductImage } from '../middleware/upload-product-image.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.post('/q', validate(requestSchemas.resourceList), listSalesmen);
router.post('/', validate(requestSchemas.salesmanCreate), createSalesman);
router.patch('/:id', validateUuidParam, validate(requestSchemas.salesmanUpdate), updateSalesman);
router.post('/:id/image', validateUuidParam, uploadProductImage, uploadSalesmanImage);
router.delete('/:id/image', validateUuidParam, removeSalesmanImage);
router.delete('/:id', validateUuidParam, deactivateSalesman);

export default router;
