import { Router } from 'express';
import {
  create,
  createSplitBill,
  decideVoidRequest,
  get,
  handoffOpenSale,
  listSaleHandoffTargets,
  listPendingSaleHandoffs,
  decideSaleHandoff,
  listSaleHandoffs,
  addSaleInternalNote,
  listSaleInternalNotes,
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
import { createPublicOrderTrackingLink } from '../controllers/public-order-tracking-controller.js';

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
router.get('/handoff-targets', authorize('admin', 'cashier', 'kasir'), attachBranchScope, listSaleHandoffTargets);
router.get('/handoffs/pending', authorize('cashier', 'kasir'), attachBranchScope, listPendingSaleHandoffs);
router.get('/mine', authorize('customer'), validateQuery(requestSchemas.saleMineList), listMine);
router.get('/search', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validateQuery(requestSchemas.saleSearch), searchSales);
router.post('/:id/tracking-link', authorize('customer'), createPublicOrderTrackingLink);
router.get('/:id/handoffs', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, authorizeSaleBranchAction('view'), listSaleHandoffs);
router.post('/:id/handoff', authorize('cashier', 'kasir'), requireSaleBranchAccess, authorizeSaleBranchAction('change'), validate(requestSchemas.saleHandoff), handoffOpenSale);
router.patch('/handoffs/:handoffId/decision', authorize('cashier', 'kasir'), attachBranchScope, validate(requestSchemas.saleHandoffDecisionParams, 'params'), validate(requestSchemas.saleHandoffDecision), decideSaleHandoff);
router.get('/:id/internal-notes', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, authorizeSaleBranchAction('view'), listSaleInternalNotes);
router.post('/:id/internal-notes', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, authorizeSaleBranchAction('change'), validate(requestSchemas.saleInternalNote), addSaleInternalNote);
router.post('/:id/receipt/resend', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, authorizeSaleBranchAction('view'), resendReceipt);
router.get('/:id', requireSaleBranchAccess, authorizeSaleBranchAction('view'), get);

export default router;
