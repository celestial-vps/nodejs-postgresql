import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { hrWorkforcePlanningSchemas as schemas } from '../dto/hr-workforce-planning-schemas.js';
import {
  coverageReport, createMySwapRequest, createShiftAssignment, generateRecurringRoster, decideSwapRequest,
  listMySchedule, listMySwapRequests, listRequirements, listSchedule, listSwapOptions, listSwapRequests,
  overtimeBudgetReport, setOvertimeBudget, setRequirement
} from '../controllers/hr-workforce-planning-controller.js';

const router = Router();
router.use(authenticate);
router.get('/me/swaps', listMySwapRequests);
router.post('/me/swaps', validate(schemas.swapCreate), createMySwapRequest);
router.get('/me/schedule', validateQuery(schemas.range), listMySchedule);
router.get('/me/swap-options', validateQuery(schemas.range), listSwapOptions);
router.get('/swaps', listSwapRequests);
router.post('/swaps/:id/decision', validateUuidParam, validate(schemas.swapDecision), decideSwapRequest);
router.use(authorize('admin'));
router.get('/schedule', validateQuery(schemas.range), listSchedule);
router.post('/schedule', validate(schemas.assignment), createShiftAssignment);
router.post('/schedule/recurring', validate(schemas.recurringRoster), generateRecurringRoster);
router.get('/coverage', validateQuery(schemas.range), coverageReport);
router.get('/requirements', validateQuery(schemas.branchQuery), listRequirements);
router.put('/requirements', validate(schemas.requirement), setRequirement);
router.get('/overtime-budget', validateQuery(schemas.overtimeQuery), overtimeBudgetReport);
router.put('/overtime-budget', validate(schemas.overtimeBudget), setOvertimeBudget);
export default router;
