import { Router } from 'express';
import {
  createPurchaseRequisition,
  listPurchaseRequisitions,
  recordPurchaseRfqQuote,
  reviewPurchaseRequisition
} from '../controllers/purchase-requisition-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', listPurchaseRequisitions);
router.post('/', validate(requestSchemas.purchaseRequisitionCreate), createPurchaseRequisition);
router.param('id', validateUuidParam);
router.patch('/:id/review', validate(requestSchemas.purchaseRequisitionReview), reviewPurchaseRequisition);
router.post('/:id/quotes', validate(requestSchemas.purchaseRfqQuote), recordPurchaseRfqQuote);

export default router;
