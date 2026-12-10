import { Router } from 'express';
import {
  create,
  createSplitBill,
  decideVoidRequest,
  get,
  listMine,
  listTransactionAnomalies,
  listVoidRequests,
  requestVoid,
  resendReceipt,
  reviewTransactionAnomaly,
  searchSales
} from '../controllers/sale-controller.js';
import { attachBranchScope, authenticate, authorize, authorizeSaleBranchAction, authorizeWarehouseBranchAction } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { assertUserCanAccessSale, assertUserCanAccessWarehouse } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';

const router = Router();

router.use(authenticate);
router.param('id', validateUuidParam);
const requireSaleBranchAccess = asyncHandler(async (request, _response, next) => {
  if (request.user.role !== 'customer') {
    await assertUserCanAccessSale(request.user, request.params.id);
  }
  next();
});
router.post(
  '/',
  validateHeader(requestSchemas.idempotencyKey, 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.saleCreate),
  asyncHandler(async (request, _response, next) => {
    if (request.user.role !== 'customer') {
      await assertUserCanAccessWarehouse(request.user, request.body.warehouseId);
    }
    next();
  }),
  authorizeWarehouseBranchAction('change'),
  create
);
router.post(
  '/split-bill',
  authorize('admin', 'cashier', 'kasir', 'salesman'),
  validateHeader(requestSchemas.idempotencyKey, 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.saleSplitBillCreate),
  authorizeWarehouseBranchAction('change'),
  createSplitBill
);
router.post('/:id/void-requests', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, validate(requestSchemas.saleVoidRequestCreate), requestVoid);
router.get('/void-requests', authorize('admin'), attachBranchScope, validateQuery(requestSchemas.saleVoidRequestList), listVoidRequests);
router.patch('/void-requests/:id/decision', authorize('admin'), attachBranchScope, validate(requestSchemas.saleVoidDecision), decideVoidRequest);
router.get('/anomaly-review', authorize('admin'), attachBranchScope, validateQuery(requestSchemas.posTransactionAnomalyList), listTransactionAnomalies);
router.patch('/anomaly-review', authorize('admin'), attachBranchScope, validate(requestSchemas.posTransactionAnomalyReview), reviewTransactionAnomaly);
router.get('/mine', authorize('customer'), validateQuery(requestSchemas.saleMineList), listMine);
router.get('/search', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validateQuery(requestSchemas.saleSearch), searchSales);
router.post('/:id/receipt/resend', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, authorizeSaleBranchAction('view'), resendReceipt);
router.get('/:id', requireSaleBranchAccess, authorizeSaleBranchAction('view'), get);

export default router;
