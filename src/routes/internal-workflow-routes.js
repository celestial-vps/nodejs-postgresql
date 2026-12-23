import { Router } from 'express';
import Joi from 'joi';
import * as controller from '../controllers/internal-workflow-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);
const admin = authorize('admin');
const staff = authorize('admin', 'cashier', 'kasir', 'salesman');
const uuid = () => Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const casePriority = Joi.string().valid('low', 'normal', 'high', 'urgent');
const caseStatus = Joi.string().valid('open', 'in_progress', 'waiting_customer', 'resolved', 'closed');
const preferenceKey = validate(Joi.object({ key: Joi.string().trim().pattern(/^[a-zA-Z0-9_.-]{1,100}$/).required() }), 'params');

// Product governance: price changes use a two-person approval, replacements remain traceable.
router.get('/products/:id/history', admin, validateUuidParam, controller.productHistory);
router.post('/products/:id/price-requests', authorize('admin', 'cashier', 'kasir'), validateUuidParam, validate(Joi.object({
  requestedPrice: Joi.number().min(0).max(999999999).precision(2).required(),
  reason: Joi.string().trim().min(5).max(500).required()
})), controller.requestPriceChange);
router.get('/price-requests', admin, validateQuery(Joi.object({
  status: Joi.string().valid('pending', 'approved', 'rejected', 'cancelled').default('pending'),
  limit: Joi.number().integer().min(1).max(300).default(100)
})), controller.listPriceRequests);
router.post('/price-requests/:id/decision', admin, validateUuidParam, validate(Joi.object({
  decision: Joi.string().valid('approved', 'rejected').required(),
  note: Joi.string().trim().max(500).allow('').default('')
})), controller.decidePriceRequest);
router.put('/products/:id/replacement', admin, validateUuidParam, validate(Joi.object({
  replacementProductId: uuid().required(),
  reason: Joi.string().trim().min(3).max(400).required()
})), controller.setReplacement);
router.get('/products/:id/replacement', staff, validateUuidParam, controller.getReplacement);
router.delete('/products/:id/replacement', admin, validateUuidParam, controller.removeReplacement);

// Internal notices show only to the intended role/branch; the read receipt is per user.
router.get('/announcements', attachBranchScope, controller.listAnnouncements);
router.post('/announcements', admin, validate(Joi.object({
  title: Joi.string().trim().min(3).max(180).required(),
  body: Joi.string().trim().min(1).max(10000).required(),
  audienceRoles: Joi.array().items(Joi.string().valid('admin', 'cashier', 'kasir', 'salesman', 'customer', 'supplier')).min(1).unique()
    .default(['admin', 'cashier', 'kasir', 'salesman']),
  branchId: uuid().allow(null).default(null),
  startsAt: Joi.date().iso().default(() => new Date()),
  endsAt: Joi.date().iso().allow(null).default(null)
})), controller.createAnnouncement);
router.post('/announcements/:id/read', validateUuidParam, controller.markAnnouncementRead);

// Personal work queues for customer complaints and service follow-up.
router.get('/service-cases', staff, validateQuery(Joi.object({
  status: caseStatus.optional(),
  priority: casePriority.optional(),
  limit: Joi.number().integer().min(1).max(300).default(100)
})), controller.listServiceCases);
router.post('/service-cases', staff, validate(Joi.object({
  customerId: uuid().allow(null).default(null),
  saleId: uuid().allow(null).default(null),
  title: Joi.string().trim().min(3).max(180).required(),
  description: Joi.string().trim().min(1).max(10000).required(),
  category: Joi.string().valid('complaint', 'return', 'product_question', 'delivery', 'payment', 'other').required(),
  priority: casePriority.default('normal'),
  assignedTo: uuid().allow(null).default(null),
  dueAt: Joi.date().iso().allow(null).default(null)
})), controller.createServiceCase);
router.patch('/service-cases/:id', staff, validateUuidParam, validate(Joi.object({
  status: caseStatus,
  priority: casePriority,
  assignedTo: uuid().allow(null),
  dueAt: Joi.date().iso().allow(null),
  resolution: Joi.string().trim().max(5000),
  note: Joi.string().trim().max(5000)
}).or('status', 'priority', 'assignedTo', 'dueAt', 'resolution')), controller.updateServiceCase);
router.get('/service-cases/:id/events', staff, validateUuidParam, controller.listServiceCaseEvents);

// Saved views/preferences are user-scoped and never shared implicitly.
router.get('/saved-views', controller.listSavedViews);
router.put('/saved-views', validate(Joi.object({
  resource: Joi.string().trim().pattern(/^[a-z0-9_.-]{2,80}$/i).required(),
  name: Joi.string().trim().min(1).max(120).required(),
  configuration: Joi.object().unknown(true).default({}),
  isDefault: Joi.boolean().default(false)
})), controller.saveView);
router.delete('/saved-views/:id', validateUuidParam, controller.deleteSavedView);
router.get('/preferences/:key', preferenceKey, controller.getPreference);
router.put('/preferences/:key', preferenceKey, validate(Joi.object({ value: Joi.any().required() })), controller.savePreference);

router.get('/vendors/scorecard', admin, validateQuery(Joi.object({
  from: Joi.date().iso().optional(),
  to: Joi.date().iso().min(Joi.ref('from')).optional()
})), controller.vendorScorecard);

export default router;
