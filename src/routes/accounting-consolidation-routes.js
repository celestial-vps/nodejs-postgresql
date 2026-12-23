import { Router } from 'express';
import { createConsolidationEntity, createIntercompanyElimination, getConsolidatedTrialBalance, listConsolidationEntities, listIntercompanyEliminations, updateConsolidationEntity } from '../controllers/accounting-consolidation-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/entities', listConsolidationEntities);
router.post('/entities', validate(requestSchemas.accountingLegalEntity), createConsolidationEntity);
router.put('/entities/:id', validateUuidParam, validate(requestSchemas.accountingLegalEntity), updateConsolidationEntity);
router.get('/trial-balance', validateQuery(requestSchemas.accountingConsolidatedTrialBalance), getConsolidatedTrialBalance);
router.get('/eliminations',validateQuery(requestSchemas.accountingIntercompanyEliminationList),listIntercompanyEliminations);
router.post('/eliminations',validate(requestSchemas.accountingIntercompanyElimination),createIntercompanyElimination);
export default router;
