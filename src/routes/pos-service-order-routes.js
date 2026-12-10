import { Router } from 'express';
import {
  addTicketStep,
  createLayaway,
  createRental,
  createSpecialOrder,
  createTicket,
  createInstructionTemplate,
  decideTicketConfiguration,
  getTicketReport,
  listLayaways,
  listRentals,
  listSpecialOrders,
  listInstructionTemplates,
  listTicketSteps,
  listTickets,
  recordLayawayPayment,
  returnRental,
  updateLayawayStatus,
  updateInstructionTemplate,
  updateSpecialOrder,
  updateTicket,
  updateTicketStep
} from '../controllers/pos-service-order-controller.js';
import { posServiceOrderSchemas } from '../dto/pos-service-order-schemas.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, attachBranchScope);
const posStaff = authorize('admin', 'cashier', 'kasir', 'salesman');

router.get('/tickets', posStaff, listTickets);
router.get('/tickets/report', posStaff, validateQuery(posServiceOrderSchemas.ticketReportQuery), getTicketReport);
router.post('/tickets', posStaff, validate(posServiceOrderSchemas.ticketCreate), createTicket);
router.patch('/tickets/:id', posStaff, validateUuidParam, validate(posServiceOrderSchemas.ticketUpdate), updateTicket);
router.post('/tickets/:id/configuration-decision', posStaff, validateUuidParam,
  validate(posServiceOrderSchemas.configurationDecision), decideTicketConfiguration);
router.get('/tickets/:id/steps', posStaff, validateUuidParam, listTicketSteps);
router.post('/tickets/:id/steps', posStaff, validateUuidParam, validate(posServiceOrderSchemas.stepCreate), addTicketStep);
router.patch('/ticket-steps/:id', posStaff, validateUuidParam, validate(posServiceOrderSchemas.stepUpdate), updateTicketStep);
router.get('/instruction-templates', posStaff, listInstructionTemplates);
router.post('/instruction-templates', posStaff,
  validate(posServiceOrderSchemas.instructionTemplateCreate), createInstructionTemplate);
router.patch('/instruction-templates/:id', posStaff, validateUuidParam,
  validate(posServiceOrderSchemas.instructionTemplateUpdate), updateInstructionTemplate);

router.get('/rentals', posStaff, listRentals);
router.post('/rentals', posStaff, validate(posServiceOrderSchemas.rentalCreate), createRental);
router.post('/rentals/:id/return', posStaff, validateUuidParam, validate(posServiceOrderSchemas.rentalReturn), returnRental);

router.get('/layaways', posStaff, listLayaways);
router.post('/layaways', posStaff, validate(posServiceOrderSchemas.layawayCreate), createLayaway);
router.post('/layaways/:id/payments', posStaff, validateUuidParam, validate(posServiceOrderSchemas.layawayPayment), recordLayawayPayment);
router.patch('/layaways/:id/status', posStaff, validateUuidParam, validate(posServiceOrderSchemas.layawayStatus), updateLayawayStatus);

router.get('/special-orders', posStaff, listSpecialOrders);
router.post('/special-orders', posStaff, validate(posServiceOrderSchemas.specialOrderCreate), createSpecialOrder);
router.patch('/special-orders/:id', posStaff, validateUuidParam,
  validate(posServiceOrderSchemas.specialOrderUpdate), updateSpecialOrder);

export default router;
