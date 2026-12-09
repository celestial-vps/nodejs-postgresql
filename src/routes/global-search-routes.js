import { Router } from 'express';
import { search } from '../controllers/global-search-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.get('/', authenticate, authorize('admin'), validateQuery(requestSchemas.globalSearch), search);

export default router;
