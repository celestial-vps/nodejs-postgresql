import { Router } from 'express';
import { createEmissionActivity, listEmissionActivities } from '../controllers/sustainability-emissions-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', validateQuery(requestSchemas.sustainabilityEmissionList), listEmissionActivities);
router.post('/', validate(requestSchemas.sustainabilityEmissionCreate), createEmissionActivity);
export default router;
