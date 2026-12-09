import { Router } from 'express';
import { create, list, update } from '../controllers/branch-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', list);
router.post('/', validate(requestSchemas.branchCreate), create);
router.patch('/:id', validateUuidParam, validate(requestSchemas.branchUpdate), update);

export default router;
