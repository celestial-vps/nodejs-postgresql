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
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { assertUserCanAccessSale } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';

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
  attachBranchScope,
  asyncHandler(async (request, _response, next) => {
    if (request.user.role === 'admin') await assertUserCanAccessSale(request.user, request.params.saleId);
    next();
  }),
  validate(requestSchemas.salesReturnParams, 'params'),
  getReturnableSaleDetails
);
router.use(authorize('admin'));
router.get('/requests', attachBranchScope, validateQuery(requestSchemas.customerReturnRequestList), listCustomerReturnRequests);
router.patch(
  '/requests/:requestId',
  validate(requestSchemas.customerReturnRequestParams, 'params'),
  attachBranchScope,
  validate(requestSchemas.customerReturnRequestReview),
  reviewCustomerReturnRequest
);
router.get('/', attachBranchScope, validateQuery(requestSchemas.salesReturnList), listReturns);
router.post(
  '/sales/:saleId',
  validate(requestSchemas.salesReturnParams, 'params'),
  attachBranchScope,
  asyncHandler(async (request, _response, next) => {
    await assertUserCanAccessSale(request.user, request.params.saleId);
    next();
  }),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.salesReturnCreate),
  createReturn
);
router.post(
  '/sales/:saleId/exchanges',
  validate(requestSchemas.salesReturnParams, 'params'),
  attachBranchScope,
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.salesExchangeCreate),
  createExchange
);

export default router;
