import { Router } from 'express';
import Joi from 'joi';
import * as controller from '../controllers/governance-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);
const admin = authorize('admin');
const dateRange = Joi.object({ from: Joi.date().iso().required(), to: Joi.date().iso().min(Joi.ref('from')).required() });

router.get('/access-reviews', admin, controller.listAccessReviews);
router.post('/access-reviews', admin, validate(Joi.object({
  name: Joi.string().trim().min(3).max(160).required(),
  dueAt: Joi.date().iso().allow(null).default(null)
})), controller.createAccessReview);
router.get('/access-reviews/:id/items', admin, controller.listAccessReviewItems);
router.post('/access-reviews/items/:itemId/decision', admin, validate(Joi.object({
  decision: Joi.string().valid('retain', 'revoke', 'change').required(),
  note: Joi.string().trim().max(500).allow('').default('')
})), controller.decideAccessReviewItem);
router.post('/access-reviews/:id/complete', admin, controller.completeAccessReview);

router.get('/sensitive-exports', admin, controller.listSensitiveExports);
router.post('/sensitive-exports', validate(Joi.object({
  exportType: Joi.string().trim().pattern(/^[a-z0-9_.-]{2,80}$/i).required(),
  filters: Joi.object().unknown(true).default({}),
  reason: Joi.string().trim().min(8).max(500).required()
})), controller.requestSensitiveExport);
router.post('/sensitive-exports/:id/decision', admin, validate(Joi.object({
  decision: Joi.string().valid('approved', 'rejected').required(),
  note: Joi.string().trim().max(500).allow('').default('')
})), controller.decideSensitiveExport);
router.post('/sensitive-exports/:id/consume', admin, controller.consumeSensitiveExport);

router.get('/kpis', admin, controller.listKpis);
router.post('/kpis', admin, validate(Joi.object({
  code: Joi.string().trim().lowercase().pattern(/^[a-z0-9_-]{2,60}$/).required(),
  label: Joi.string().trim().min(2).max(120).required(),
  metric: Joi.string().valid('sales_net', 'sales_count', 'average_order_value', 'units_sold', 'gross_margin', 'return_rate').required(),
  displayOrder: Joi.number().integer().min(0).default(0)
})), controller.createKpi);
router.get('/kpis/summary', admin, validateQuery(dateRange), controller.summarizeKpis);
router.get('/sales-anomalies', admin, controller.listSalesAnomalies);

router.post('/storefront/events', validate(Joi.object({
  sessionId: Joi.string().trim().min(8).max(200).required(),
  eventId: Joi.string().trim().min(8).max(120).required(),
  eventName: Joi.string().valid('visit', 'product_view', 'add_to_cart', 'checkout_started', 'purchase').required(),
  productId: Joi.string().guid().allow(null).default(null),
  saleId: Joi.string().guid().allow(null).default(null),
  branchId: Joi.string().guid().allow(null).default(null)
})), controller.recordStorefrontEvent);
router.get('/storefront/funnel', admin, validateQuery(dateRange), controller.storefrontFunnel);
router.get('/storefront/affinity', admin, controller.storefrontAffinity);

router.get('/vendors/price-comparison', admin, validateQuery(Joi.object({
  itemType: Joi.string().valid('product', 'raw-material').required()
})), controller.vendorPriceComparison);
export default router;
