import { Router } from 'express';
import {
  listSupplierCostChanges,
  requestSupplierCostChange,
  reviewSupplierCostChange
} from '../controllers/supplier-cost-approval-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', listSupplierCostChanges);
router.post('/raw-materials/:rawMaterialId', validateUuidParam, validate(requestSchemas.supplierCostChangeRequest), requestSupplierCostChange);
router.patch('/:id', validateUuidParam, validate(requestSchemas.supplierCostChangeReview), reviewSupplierCostChange);

export default router;
