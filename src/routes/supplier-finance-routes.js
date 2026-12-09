import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { supplierFinanceSchemas } from '../dto/supplier-finance-schemas.js';
import {
  createPaymentBatch, listReconciliations, previewStatement,
  reconcileStatement, reviewPaymentBatch
} from '../controllers/supplier-finance-controller.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.post('/reconciliations/preview', validate(supplierFinanceSchemas.preview), previewStatement);
router.post('/reconciliations', validate(supplierFinanceSchemas.preview), reconcileStatement);
router.get('/reconciliations', validateQuery(supplierFinanceSchemas.list), listReconciliations);
router.post('/payment-batches', validate(supplierFinanceSchemas.paymentBatch), createPaymentBatch);
router.post('/payment-batches/:id/review', validateUuidParam, reviewPaymentBatch);
export default router;
