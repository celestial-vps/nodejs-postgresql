import { Router } from 'express';
import { listNotificationRoutingRules, updateNotificationRoutingRule } from '../controllers/notification-routing-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', listNotificationRoutingRules);
router.patch('/:id', validateUuidParam, validate(requestSchemas.notificationRoutingRuleUpdate), updateNotificationRoutingRule);
export default router;
