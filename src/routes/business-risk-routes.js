import { Router } from 'express';
import {
  createBusinessRisk, getBusinessDependencyMap, getBusinessRiskHistory, listBusinessRisks,
  simulateBranchClosure, simulateWarehouseClosure, updateBusinessRisk
} from '../controllers/business-risk-controller.js';
import { businessRiskSchemas } from '../dto/business-risk-schemas.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/risks', listBusinessRisks);
router.post('/risks', validate(businessRiskSchemas.createRisk), createBusinessRisk);
router.patch('/risks/:id', validateUuidParam, validate(businessRiskSchemas.updateRisk), updateBusinessRisk);
router.get('/risks/:id/history', validateUuidParam, getBusinessRiskHistory);
router.get('/dependencies', getBusinessDependencyMap);
router.post('/simulate/warehouse-closure', validate(businessRiskSchemas.warehouseImpact), simulateWarehouseClosure);
router.post('/simulate/branch-closure', validate(businessRiskSchemas.branchImpact), simulateBranchClosure);

export default router;
