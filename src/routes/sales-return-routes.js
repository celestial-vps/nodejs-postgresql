import { Router } from 'express';
import {
  createReturn,
  getReturnableSaleDetails,
  listReturns
} from '../controllers/sales-return-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', validateQuery(requestSchemas.salesReturnList), listReturns);
router.get('/sales/:saleId', validate(requestSchemas.salesReturnParams, 'params'), getReturnableSaleDetails);
router.post(
  '/sales/:saleId',
  validate(requestSchemas.salesReturnParams, 'params'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.salesReturnCreate),
  createReturn
);

export default router;
