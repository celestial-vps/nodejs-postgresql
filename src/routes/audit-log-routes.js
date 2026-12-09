import { Router } from 'express';
import { exportCsv, list } from '../controllers/audit-log-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/export.csv', validateQuery(requestSchemas.auditLogExport), exportCsv);
router.get('/', validateQuery(requestSchemas.auditLogList), list);

export default router;
