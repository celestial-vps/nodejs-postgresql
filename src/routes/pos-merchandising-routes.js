import { Router } from 'express';
import {
  createQualityHold,
  createShelfInspection,
  createShelfLayout,
  createSubstitute,
  decideQualityHold,
  deactivateSubstitute,
  getMarkdownPolicy,
  getReadiness,
  listBranchProducts,
  listDisplayStock,
  listQualityHolds,
  listShelfInspections,
  listShelfLayouts,
  listStatusHistory,
  listSubstitutes,
  previewCatalog,
  setDisplayStock,
  setMarkdownPolicy,
  setProductStatus,
  setReadiness,
  updateShelfLayout
} from '../controllers/pos-merchandising-controller.js';
import { posMerchandisingSchemas as schemas } from '../dto/pos-merchandising-schemas.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

router.get('/catalog-preview', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.previewQuery, 'query'), previewCatalog);

router.get('/branches/:branchId/products', authorize('admin'), validate(schemas.branchParams, 'params'), validate(schemas.productListQuery, 'query'), listBranchProducts);
router.put('/branches/:branchId/products/:productId/status', authorize('admin'), validate(schemas.branchProductParams, 'params'), validate(schemas.productStatus), setProductStatus);
router.get('/branches/:branchId/products/:productId/history', authorize('admin'), validate(schemas.productHistoryParams, 'params'), listStatusHistory);
router.get('/branches/:branchId/products/:productId/readiness', authorize('admin'), validate(schemas.branchProductParams, 'params'), getReadiness);
router.put('/readiness', authorize('admin'), validate(schemas.readiness), setReadiness);

router.get('/quality-holds', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.branchQuery, 'query'), listQualityHolds);
router.post('/quality-holds', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.qualityHoldCreate), createQualityHold);
router.patch('/quality-holds/:id/decision', authorize('admin'), validateUuidParam, validate(schemas.qualityHoldDecision), decideQualityHold);

router.get('/display-stock', authorize('admin'), validate(schemas.branchQuery, 'query'), listDisplayStock);
router.put('/display-stock', authorize('admin'), validate(schemas.displayStock), setDisplayStock);
router.get('/markdown-policy', authorize('admin'), validate(schemas.branchQuery, 'query'), getMarkdownPolicy);
router.put('/markdown-policy', authorize('admin'), validate(schemas.markdownPolicy), setMarkdownPolicy);

router.get('/substitutes', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.substituteQuery, 'query'), listSubstitutes);
router.post('/substitutes', authorize('admin'), validate(schemas.substituteCreate), createSubstitute);
router.post('/substitutes/:id/deactivate', authorize('admin'), validateUuidParam, deactivateSubstitute);

router.get('/shelf-layouts', authorize('admin'), validate(schemas.branchQuery, 'query'), listShelfLayouts);
router.post('/shelf-layouts', authorize('admin'), validate(schemas.shelfLayoutCreate), createShelfLayout);
router.patch('/shelf-layouts/:id', authorize('admin'), validateUuidParam, validate(schemas.shelfLayoutCreate), updateShelfLayout);
router.get('/shelf-layouts/:id/inspections', authorize('admin'), validateUuidParam, listShelfInspections);
router.post('/shelf-layouts/:id/inspections', authorize('admin'), validateUuidParam, validate(schemas.shelfInspection), createShelfInspection);

export default router;
