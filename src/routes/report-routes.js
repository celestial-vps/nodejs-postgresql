import { Router } from 'express';
import {
  daily, equipmentReport, monthly, profitLossReport, purchasesReport, rawMaterialsReport, salesReport
} from '../controllers/report-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/daily', validateQuery(requestSchemas.dailyReport), daily);
router.get('/monthly', validateQuery(requestSchemas.monthlyReport), monthly);
router.get('/sales', validateQuery(requestSchemas.reportRange), salesReport);
router.get('/purchases', validateQuery(requestSchemas.reportRange), purchasesReport);
router.get('/raw-materials', rawMaterialsReport);
router.get('/equipment', equipmentReport);
router.get('/profit-loss', validateQuery(requestSchemas.reportRange), profitLossReport);
export default router;
