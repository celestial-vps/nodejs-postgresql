import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { validateUuidParam } from '../middleware/validate.js';
import { posCashierDraftSchemas } from '../dto/pos-cashier-draft-schemas.js';
import { deleteCashierDraft, listCashierDrafts, saveCashierDraft } from '../controllers/pos-cashier-draft-controller.js';
import { assertUserCanAccessWarehouse } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';

const router = Router();
router.use(authenticate, authorize('admin', 'cashier', 'kasir', 'salesman'));
router.get('/', listCashierDrafts);
router.post('/', validate(posCashierDraftSchemas.create), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.body.warehouseId);
  next();
}), saveCashierDraft);
router.delete('/:id', validateUuidParam, deleteCashierDraft);

export default router;
