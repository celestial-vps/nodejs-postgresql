import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { createMine, listAll, listMine, updateStatus } from '../controllers/product-warranty-controller.js';

const router = Router();

router.use(authenticate);
router.get('/mine', authorize('customer'), validateQuery(requestSchemas.warrantyClaimList), listMine);
router.post(
  '/mine',
  authorize('customer'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.warrantyClaimCreate),
  createMine
);
router.use(authorize('admin'));
router.get('/', validateQuery(requestSchemas.warrantyClaimList), listAll);
router.patch(
  '/:claimId',
  validate(requestSchemas.warrantyClaimParams, 'params'),
  validate(requestSchemas.warrantyClaimUpdate),
  updateStatus
);

export default router;
