import { Router } from 'express';
import {
  attachOperationalModule, createOperationalRecord, getOperationalModuleConfig,
  listOperationalRecords, lookupOperationalReference, reviewOperationalRecord
} from '../controllers/operational-register-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/:moduleKey/config', attachOperationalModule, getOperationalModuleConfig);
router.get('/:moduleKey/records', attachOperationalModule, validateQuery(requestSchemas.operationalRegisterList), listOperationalRecords);
router.post('/:moduleKey/records', attachOperationalModule, validate(requestSchemas.operationalRegisterCreate), createOperationalRecord);
router.get('/:moduleKey/lookups/:fieldKey', attachOperationalModule, validateQuery(requestSchemas.operationalRegisterLookup), lookupOperationalReference);
router.patch('/:moduleKey/records/:id/review', attachOperationalModule, validateUuidParam, validate(requestSchemas.operationalRegisterReview), reviewOperationalRecord);
export default router;
