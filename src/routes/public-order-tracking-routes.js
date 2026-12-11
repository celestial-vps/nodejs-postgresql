import { Router } from 'express';
import { getPublicOrderStatus, getPublicQueueEstimate } from '../controllers/public-order-tracking-controller.js';
import { validate } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.get('/queue/:branchId', validate(requestSchemas.publicQueueEstimateParams, 'params'), getPublicQueueEstimate);
router.get('/:token', validate(requestSchemas.publicOrderTrackingToken, 'params'), getPublicOrderStatus);
export default router;
