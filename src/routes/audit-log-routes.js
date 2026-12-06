import { Router } from 'express';
import { list } from '../controllers/audit-log-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', validateQuery(requestSchemas.auditLogList), list);

export default router;
