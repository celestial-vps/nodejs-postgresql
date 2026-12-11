import { Router } from 'express';
import { createBusinessScenario, listBusinessScenarios, compareBusinessScenarioActuals, reviewBusinessScenario, updateBusinessOpeningProgress } from '../controllers/business-planning-controller.js';
import { businessPlanningSchemas } from '../dto/business-planning-schemas.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/scenarios', listBusinessScenarios);
router.post('/scenarios', validate(businessPlanningSchemas.createScenario), createBusinessScenario);
router.patch('/scenarios/:id/review', validateUuidParam, validate(businessPlanningSchemas.reviewScenario), reviewBusinessScenario);
router.patch('/scenarios/:id/opening-progress', validateUuidParam, validate(businessPlanningSchemas.openingProgress), updateBusinessOpeningProgress);
router.get('/scenarios/:id/actuals', validateUuidParam, compareBusinessScenarioActuals);

export default router;
