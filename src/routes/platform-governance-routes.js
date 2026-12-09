import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { platformGovernanceSchemas } from '../dto/platform-governance-schemas.js';
import { createCustomField, evaluateFeatureFlag, getApiCatalog, getCustomValues, listCustomFields, listFeatureFlags, schemaDrift, setCustomValues, setFeatureFlag } from '../controllers/platform-governance-controller.js';

const router = Router();
router.use(authenticate);
router.post('/feature-flags/evaluate', validate(platformGovernanceSchemas.flagEvaluation), evaluateFeatureFlag);
router.use(authorize('admin'));
router.get('/feature-flags', validateQuery(platformGovernanceSchemas.flagsQuery), listFeatureFlags);
router.put('/feature-flags', validate(platformGovernanceSchemas.flag), setFeatureFlag);
router.get('/custom-fields', validateQuery(platformGovernanceSchemas.customFieldsQuery), listCustomFields);
router.post('/custom-fields', validate(platformGovernanceSchemas.field), createCustomField);
router.get('/custom-fields/:entityType/:recordId', validate(platformGovernanceSchemas.valuesParams, 'params'), getCustomValues);
router.put('/custom-fields/:entityType/:recordId', validate(platformGovernanceSchemas.valuesParams, 'params'), validate(platformGovernanceSchemas.values), setCustomValues);
router.get('/schema-drift', schemaDrift);
router.get('/api-catalog', getApiCatalog);
export default router;
