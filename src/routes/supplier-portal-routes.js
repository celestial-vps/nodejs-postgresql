import { Router } from 'express';
import {
  listSupplierPurchaseOrders,
  respondToSupplierPurchaseOrder
} from '../controllers/supplier-portal-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateHeader, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('supplier'));
router.get('/purchase-orders', validateQuery(requestSchemas.supplierPortalList), listSupplierPurchaseOrders);
router.post(
  '/purchase-orders/:purchaseOrderId/response',
  validate(requestSchemas.supplierPortalPurchaseOrderParams, 'params'),
  validateHeader(requestSchemas.idempotencyKey.required(), 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.supplierPortalResponseCreate),
  respondToSupplierPurchaseOrder
);

export default router;
