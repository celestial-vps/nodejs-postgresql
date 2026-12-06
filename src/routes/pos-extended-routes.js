import { Router } from 'express';
import {
  closeShift,
  archivePriceRule,
  createPromotion,
  createPriceRule,
  enqueueOfflineSale,
  getAnalytics,
  getBusinessPolicy,
  getCurrentShift,
  importSettlementCsv,
  listActivePromotions,
  listOfflineSubmissions,
  listPriceRules,
  listPromotions,
  listSettlementImports,
  listShifts,
  openShift,
  syncXenditSettlements,
  syncOfflineSubmission,
  updateBusinessPolicy,
  quoteCurrentPrices
} from '../controllers/pos-extended-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate);

router.get('/shifts/current', authorize('admin', 'cashier', 'kasir', 'salesman'), getCurrentShift);
router.post('/shifts', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posShiftOpen), openShift);
router.post('/shifts/:id/close', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, validate(schemas.posShiftClose), closeShift);
router.get('/offline-queue', authorize('admin', 'cashier', 'kasir', 'salesman'), validateQuery(schemas.posListQuery), listOfflineSubmissions);
router.post('/offline-queue', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posOfflineSubmission), enqueueOfflineSale);
router.post('/offline-queue/:id/sync', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, syncOfflineSubmission);
router.get('/promotions/active', authorize('admin', 'cashier', 'kasir', 'salesman'), listActivePromotions);

router.get('/shifts', authorize('admin'), validateQuery(schemas.posListQuery), listShifts);
router.get('/promotions', authorize('admin'), listPromotions);
router.post('/promotions', authorize('admin'), validate(schemas.posPromotionCreate), createPromotion);
router.get('/business-policy', authorize('admin', 'cashier', 'kasir', 'salesman'), getBusinessPolicy);
router.patch('/business-policy', authorize('admin'), validate(schemas.posBusinessPolicyUpdate), updateBusinessPolicy);
router.post('/price-rules/quote', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posPriceQuote), quoteCurrentPrices);
router.get('/price-rules', authorize('admin'), validateQuery(schemas.posPriceRuleList), listPriceRules);
router.post('/price-rules', authorize('admin'), validate(schemas.posPriceRuleCreate), createPriceRule);
router.post('/price-rules/:id/archive', authorize('admin'), validateUuidParam, archivePriceRule);
router.post('/settlements/imports', authorize('admin'), validate(schemas.posSettlementCsvImport), importSettlementCsv);
router.post('/settlements/xendit-sync', authorize('admin'), validate(schemas.posXenditSettlementSync), syncXenditSettlements);
router.get('/settlements/imports', authorize('admin'), listSettlementImports);
router.get('/analytics', authorize('admin'), validateQuery(schemas.posAnalyticsQuery), getAnalytics);

export default router;
