import { Router } from 'express';
import {
  createCustomerReturnRequest,
  createExchange,
  createReturn,
  getReturnableSaleDetails,
  listCustomerReturnRequests,
  listMyReturns,
  listMyCustomerReturnRequests,
  listReturns,
  reviewCustomerReturnRequest
} from '../controllers/sales-return-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate);
router.get('/mine', authorize('customer'), validateQuery(requestSchemas.salesReturnList), listMyReturns);
router.get('/requests/mine', authorize('customer'), validateQuery(requestSchemas.customerReturnRequestList), listMyCustomerReturnRequests);
router.post(
  '/requests/sales/:saleId',
  authorize('customer'),
  validate(requestSchemas.salesReturnParams, 'params'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.customerReturnRequestCreate),
  createCustomerReturnRequest
);
router.get(
  '/sales/:saleId',
  authorize('customer', 'admin'),
  validate(requestSchemas.salesReturnParams, 'params'),
  getReturnableSaleDetails
);
router.use(authorize('admin'));
router.get('/requests', validateQuery(requestSchemas.customerReturnRequestList), listCustomerReturnRequests);
router.patch(
  '/requests/:requestId',
  validate(requestSchemas.customerReturnRequestParams, 'params'),
  validate(requestSchemas.customerReturnRequestReview),
  reviewCustomerReturnRequest
);
router.get('/', validateQuery(requestSchemas.salesReturnList), listReturns);
router.post(
  '/sales/:saleId',
  validate(requestSchemas.salesReturnParams, 'params'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.salesReturnCreate),
  createReturn
);
router.post(
  '/sales/:saleId/exchanges',
  validate(requestSchemas.salesReturnParams, 'params'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.salesExchangeCreate),
  createExchange
);

export default router;
