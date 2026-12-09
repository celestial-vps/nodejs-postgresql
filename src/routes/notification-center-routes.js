import { Router } from 'express';
import { listMine, markAllRead, markRead } from '../controllers/notification-center-controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate);
router.get('/', validateQuery(requestSchemas.notificationList), listMine);
router.post('/read-all', markAllRead);
router.post('/:id/read', validate(requestSchemas.notificationRead, 'params'), markRead);

export default router;
