import { Router } from 'express';
import {
  completeChecklist,
  createIncident,
  createMaintenance,
  createTask,
  createWaste,
  createTemperatureLog,
  createCleanlinessLog,
  createAssetHandover,
  getChecklist,
  listIncidents,
  listMaintenance,
  listTasks,
  listWarehouses,
  listWaste,
  listTemperatureLogs,
  listCleanlinessLogs,
  listAssetHandovers,
  resolveIncident,
  saveChecklist,
  returnAssetHandover,
  updateTask
} from '../controllers/store-operations-controller.js';
import {
  createBranchOperatingCost,
  getBranchOperatingCostTrends,
  listBranchOperatingCosts
} from '../controllers/branch-operating-cost-controller.js';
import {
  listBranchBudgets,
  reportBranchBudgets,
  saveBranchBudget
} from '../controllers/branch-budget-controller.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import Joi from 'joi';
import { getMaintenanceBacklog, getWasteSummary } from '../controllers/store-operations-report-controller.js';

const router = Router();

router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/warehouses', listWarehouses);
router.get('/checklists', validateQuery(schemas.storeOperationsChecklistQuery), getChecklist);
router.post('/checklists', validate(schemas.storeOperationsChecklistSave), saveChecklist);
router.post('/checklists/:id/complete', validateUuidParam, completeChecklist);
router.get('/tasks', validateQuery(schemas.storeOperationsList), listTasks);
router.post('/tasks', validate(schemas.storeBranchTaskCreate), createTask);
router.patch('/tasks/:id', validateUuidParam, validate(schemas.storeBranchTaskUpdate), updateTask);
router.get('/incidents', validateQuery(schemas.storeOperationsList), listIncidents);
router.post('/incidents', validate(schemas.storeIncidentCreate), createIncident);
router.post('/incidents/:id/resolve', validateUuidParam, validate(schemas.storeIncidentResolve), resolveIncident);
router.get('/maintenance', validateQuery(schemas.storeOperationsList), listMaintenance);
router.get('/maintenance-backlog', validateQuery(Joi.object({
  from: Joi.date().iso().allow(null).default(null),
  to: Joi.date().iso().default(() => new Date(Date.now()+90*86400000).toISOString().slice(0,10))
}).custom((value,helpers)=>value.from&&value.from>value.to?helpers.error('date.order'):value)), getMaintenanceBacklog);
router.post('/maintenance', validate(schemas.equipmentMaintenanceCreate), createMaintenance);
router.get('/waste', validateQuery(schemas.storeOperationsList), listWaste);
router.get('/sustainability/waste-summary', validateQuery(Joi.object({
  from: Joi.date().iso().default(() => new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1).toISOString().slice(0, 10)),
  to: Joi.date().iso().default(() => new Date().toISOString().slice(0, 10))
}).custom((value, helpers) => value.from > value.to ? helpers.error('date.order') : value)), getWasteSummary);
router.post('/waste', validate(schemas.storeWasteCreate), createWaste);
router.get('/temperatures', validateQuery(schemas.storeOperationsList), listTemperatureLogs);
router.post('/temperatures', validate(schemas.storeTemperatureLogCreate), createTemperatureLog);
router.get('/cleanliness', validateQuery(schemas.storeOperationsList), listCleanlinessLogs);
router.post('/cleanliness', validate(schemas.storeCleanlinessLogCreate), createCleanlinessLog);
router.get('/asset-handovers', validateQuery(schemas.storeOperationsList), listAssetHandovers);
router.post('/asset-handovers', validate(schemas.storeAssetHandoverCreate), createAssetHandover);
router.post('/asset-handovers/:id/return', validateUuidParam, validate(schemas.storeAssetHandoverReturn), returnAssetHandover);
router.get('/expenses', validateQuery(schemas.branchOperatingCostList), listBranchOperatingCosts);
router.post('/expenses', validate(schemas.branchOperatingCostCreate), createBranchOperatingCost);
router.get('/expenses/trends', validateQuery(schemas.branchOperatingCostTrends), getBranchOperatingCostTrends);
router.get('/budgets', validateQuery(schemas.branchBudgetQuery), listBranchBudgets);
router.get('/budgets/report', validateQuery(schemas.branchBudgetQuery), reportBranchBudgets);
router.put('/budgets', validate(schemas.branchBudgetCreate), saveBranchBudget);

export default router;
