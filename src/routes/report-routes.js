import { Router } from 'express';
import {
  daily, equipmentReport, monthly, profitLossReport, purchasesReport, rawMaterialsReport, salesReport
} from '../controllers/report-controller.js';
import {
  createScheduledCustomReport,
  deactivateScheduledCustomReport,
  listScheduledCustomReports
} from '../controllers/scheduled-custom-report-controller.js';
import {
  applyRequestedBranchScope, attachBranchScope, authenticate, authorize, requireSingleBranchForScopedReport
} from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/daily', validateQuery(requestSchemas.dailyReport), applyRequestedBranchScope, daily);
router.get('/monthly', validateQuery(requestSchemas.monthlyReport), applyRequestedBranchScope, monthly);
router.get('/sales', validateQuery(requestSchemas.reportRange), applyRequestedBranchScope, salesReport);
router.get('/purchases', validateQuery(requestSchemas.reportRange), applyRequestedBranchScope, purchasesReport);
router.get('/raw-materials', validateQuery(requestSchemas.branchReport), applyRequestedBranchScope, rawMaterialsReport);
router.get('/equipment', validateQuery(requestSchemas.branchReport), applyRequestedBranchScope, equipmentReport);
router.get('/profit-loss', validateQuery(requestSchemas.reportRange), applyRequestedBranchScope, profitLossReport);
router.get('/schedules', validateQuery(requestSchemas.scheduledCustomReportList), applyRequestedBranchScope, listScheduledCustomReports);
router.post('/schedules', validate(requestSchemas.scheduledCustomReportCreate), applyRequestedBranchScope,
  requireSingleBranchForScopedReport, createScheduledCustomReport);
router.delete('/schedules/:id', validateUuidParam, deactivateScheduledCustomReport);
export default router;
