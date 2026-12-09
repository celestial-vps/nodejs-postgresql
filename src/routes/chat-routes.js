import { Router } from 'express';
import { history } from '../controllers/chat-controller.js';
import {
  addTicketMessage,
  createTicket,
  listTicketMessages,
  listTickets,
  updateTicketStatus
} from '../controllers/support-ticket-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { supportTicketSchemas } from '../dto/support-ticket-schemas.js';

const router = Router();
router.get('/messages', authenticate, validateQuery(requestSchemas.chatHistory), history);
router.get('/tickets', authenticate, validateQuery(supportTicketSchemas.list), listTickets);
router.post('/tickets', authenticate, validate(supportTicketSchemas.create), createTicket);
router.get('/tickets/:id/messages', authenticate, validateUuidParam, listTicketMessages);
router.post('/tickets/:id/messages', authenticate, validateUuidParam, validate(supportTicketSchemas.message), addTicketMessage);
router.patch('/tickets/:id/status', authenticate, authorize('admin'), validateUuidParam, validate(supportTicketSchemas.status), updateTicketStatus);
export default router;
