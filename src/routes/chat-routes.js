import { Router } from 'express';
import { history } from '../controllers/chat-controller.js';
import { authenticate } from '../middleware/auth.js';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.get('/messages', authenticate, validateQuery(requestSchemas.chatHistory), history);
export default router;
