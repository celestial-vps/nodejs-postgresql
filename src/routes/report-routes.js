import { Router } from 'express';
import {
  daily, equipmentReport, monthly, profitLossReport, purchasesReport, rawMaterialsReport, salesReport
} from '../controllers/report-controller.js';
import {
  createScheduledCustomReport,
  deactivateScheduledCustomReport,
  listScheduledCustomReports
} from '../controllers/scheduled-custom-report-controller.js';
import { attachBranchScope, authenticate, authorize, requireUnscopedAccess } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/daily', validateQuery(requestSchemas.dailyReport), daily);
router.get('/monthly', validateQuery(requestSchemas.monthlyReport), monthly);
router.get('/sales', validateQuery(requestSchemas.reportRange), salesReport);
router.get('/purchases', requireUnscopedAccess, validateQuery(requestSchemas.reportRange), purchasesReport);
router.get('/raw-materials', requireUnscopedAccess, rawMaterialsReport);
router.get('/equipment', requireUnscopedAccess, equipmentReport);
router.get('/profit-loss', requireUnscopedAccess, validateQuery(requestSchemas.reportRange), profitLossReport);
router.get('/schedules', requireUnscopedAccess, validateQuery(requestSchemas.scheduledCustomReportList), listScheduledCustomReports);
router.post('/schedules', requireUnscopedAccess, validate(requestSchemas.scheduledCustomReportCreate), createScheduledCustomReport);
router.delete('/schedules/:id', requireUnscopedAccess, validateUuidParam, deactivateScheduledCustomReport);
export default router;
