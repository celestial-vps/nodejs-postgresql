import { Router } from 'express';
import { createManualTaxSubmission, listManualTaxSubmissions, updateManualTaxSubmission } from '../controllers/manual-tax-submission-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', listManualTaxSubmissions);
router.post('/', validate(requestSchemas.manualTaxSubmissionCreate), createManualTaxSubmission);
router.patch('/:id', validateUuidParam, validate(requestSchemas.manualTaxSubmissionUpdate), updateManualTaxSubmission);
export default router;
