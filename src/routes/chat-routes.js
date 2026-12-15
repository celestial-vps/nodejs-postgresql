import { Router } from 'express';
import { history } from '../controllers/chat-controller.js';
import {
  addTicketMessage,
  createTicket,
  listTicketMessages,
  listTickets,
  updateTicketStatus,
  assignTicket,
  getTicketEvents,
  getSupportAgents,
  getSupportRequesters,
  getTicketReadState,
  markTicketRead,
  addTicketAttachment,
  downloadTicketAttachment,
  getChatContacts,
  createContactConversation
} from '../controllers/support-ticket-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { supportTicketSchemas } from '../dto/support-ticket-schemas.js';
import { uploadSupportTicketAttachment } from '../middleware/upload-support-ticket-attachment.js';
import { redisRateLimit } from '../middleware/rate-limit.js';

const router = Router();
router.get('/messages', authenticate, validateQuery(requestSchemas.chatHistory), history);
router.get('/tickets', authenticate, validateQuery(supportTicketSchemas.list), listTickets);
router.post('/tickets', authenticate, validate(supportTicketSchemas.create), createTicket);
router.get('/tickets/agents', authenticate, getSupportAgents);
router.get('/tickets/requesters', authenticate, getSupportRequesters);
router.get('/tickets/contacts', authenticate, authorize('admin'), validateQuery(supportTicketSchemas.contactList), getChatContacts);
router.post('/tickets/contact-conversations', authenticate, authorize('admin'), validate(supportTicketSchemas.contactConversation), createContactConversation);
router.get('/tickets/:id/attachments/:filename', authenticate, validateUuidParam, downloadTicketAttachment);
router.post('/tickets/:id/attachments', authenticate, redisRateLimit({ keyPrefix: 'rate:support-message', limit: 30, windowSeconds: 60, key: request => request.user.id }), validateUuidParam, uploadSupportTicketAttachment, addTicketAttachment);
router.get('/tickets/:id/messages', authenticate, validateUuidParam, listTicketMessages);
router.get('/tickets/:id/events', authenticate, validateUuidParam, getTicketEvents);
router.get('/tickets/:id/read-state', authenticate, validateUuidParam, getTicketReadState);
router.post('/tickets/:id/read', authenticate, validateUuidParam, markTicketRead);
router.post('/tickets/:id/messages', authenticate, redisRateLimit({ keyPrefix: 'rate:support-message', limit: 30, windowSeconds: 60, key: request => request.user.id }), validateUuidParam, validate(supportTicketSchemas.message), addTicketMessage);
router.patch('/tickets/:id/assignment', authenticate, authorize('admin'), validateUuidParam, validate(supportTicketSchemas.assignment), assignTicket);
router.patch('/tickets/:id/status', authenticate, authorize('admin'), validateUuidParam, validate(supportTicketSchemas.status), updateTicketStatus);
export default router;
