import { Router } from 'express';
import { registerDevice, removeDevice } from '../controllers/notification-controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate);
router.post('/devices', validate(requestSchemas.pushDeviceRegister), registerDevice);
router.delete('/devices', validate(requestSchemas.pushDeviceDelete), removeDevice);

export default router;
