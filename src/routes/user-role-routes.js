import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { create, list, update } from '../controllers/user-role-controller.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', list);
router.post('/', validate(requestSchemas.userRoleCreate), create);
router.param('id', validateUuidParam);
router.patch('/:id', validate(requestSchemas.userRoleUpdate), update);

export default router;
