import { Router } from 'express';
import { create, list, remove, resetAccess, update } from '../controllers/user-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';

const router = Router();
import { requestSchemas } from '../dto/request-schemas.js';

router.use(authenticate, authorize('admin'));
router.get('/', validate(requestSchemas.userList, 'query'), list);
router.post('/', validate(requestSchemas.userCreate), create);
router.patch('/:id', validateUuidParam, validate(requestSchemas.userUpdate), update);
router.post('/:id/reset-access', validateUuidParam, validate(requestSchemas.userResetAccess), resetAccess);
router.delete('/:id', validateUuidParam, remove);
export default router;
