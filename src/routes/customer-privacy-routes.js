import { Router } from 'express';
import {
  completePrivacyRequest,
  createMyPrivacyRequest,
  exportMyCustomerData,
  listMyPrivacyRequests,
  listPrivacyRequests,
  listPrivacyRetentionCandidates,
  listPrivacyRetentionPolicies,
  redactExpiredSupportTicket,
  reviewPrivacyRequest,
  updatePrivacyRetentionPolicy
} from '../controllers/customer-privacy-controller.js';
import { customerPrivacySchemas as schemas } from '../dto/customer-privacy-schemas.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();

router.get('/me/requests', authenticate, authorize('customer'), validateQuery(schemas.list), listMyPrivacyRequests);
router.post('/me/requests', authenticate, authorize('customer'), validate(schemas.createRequest), createMyPrivacyRequest);
router.get('/me/export', authenticate, authorize('customer'), validateQuery(schemas.export), exportMyCustomerData);

router.use(authenticate, authorize('admin'));
router.get('/requests', validateQuery(schemas.list), listPrivacyRequests);
router.patch('/requests/:id/review', validateUuidParam, validate(schemas.review), reviewPrivacyRequest);
router.post('/requests/:id/complete', validateUuidParam, completePrivacyRequest);
router.get('/retention-policies', listPrivacyRetentionPolicies);
router.get('/retention-candidates', validateQuery(schemas.retentionCandidates), listPrivacyRetentionCandidates);
router.post('/retention-candidates/support/:id/redact', validateUuidParam, validate(schemas.retentionReview), redactExpiredSupportTicket);
router.put('/retention-policies/:dataCategory', validate(schemas.retentionCategory, 'params'), validate(schemas.retentionPolicy), updatePrivacyRetentionPolicy);

export default router;
