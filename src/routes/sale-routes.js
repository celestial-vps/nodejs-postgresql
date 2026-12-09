import { Router } from 'express';
import {
  create,
  decideVoidRequest,
  get,
  listMine,
  listTransactionAnomalies,
  listVoidRequests,
  requestVoid,
  reviewTransactionAnomaly
} from '../controllers/sale-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { assertUserCanAccessSale } from '../services/branch-access-service.js';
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
  create
);
router.post('/:id/void-requests', authorize('admin', 'cashier', 'kasir', 'salesman'), requireSaleBranchAccess, validate(requestSchemas.saleVoidRequestCreate), requestVoid);
router.get('/void-requests', authorize('admin'), validateQuery(requestSchemas.saleVoidRequestList), listVoidRequests);
router.patch('/void-requests/:id/decision', authorize('admin'), validate(requestSchemas.saleVoidDecision), decideVoidRequest);
router.get('/anomaly-review', authorize('admin'), validateQuery(requestSchemas.posTransactionAnomalyList), listTransactionAnomalies);
router.patch('/anomaly-review', authorize('admin'), validate(requestSchemas.posTransactionAnomalyReview), reviewTransactionAnomaly);
router.get('/mine', authorize('customer'), validateQuery(requestSchemas.saleMineList), listMine);
router.get('/:id', requireSaleBranchAccess, get);

export default router;
