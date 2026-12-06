import { Router } from 'express';
import {
  createCustomer,
  deactivateCustomer,
  listCustomers,
  removeCustomerImage,
  updateCustomer,
  uploadCustomerImage
} from '../controllers/customer-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { uploadProductImage } from '../middleware/upload-product-image.js';

const router = Router();

router.post('/q', authenticate, authorize('admin', 'cashier', 'kasir', 'salesman'), validate(requestSchemas.resourceList), listCustomers);
router.post('/', authenticate, authorize('admin'), validate(requestSchemas.customerCreate), createCustomer);
router.patch('/:id', authenticate, authorize('admin'), validateUuidParam, validate(requestSchemas.customerUpdate), updateCustomer);
router.post('/:id/image', authenticate, authorize('admin'), validateUuidParam, uploadProductImage, uploadCustomerImage);
router.delete('/:id/image', authenticate, authorize('admin'), validateUuidParam, removeCustomerImage);
router.delete('/:id', authenticate, authorize('admin'), validateUuidParam, deactivateCustomer);

export default router;
