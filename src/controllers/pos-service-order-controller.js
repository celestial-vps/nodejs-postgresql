import { posServiceOrderService } from '../services/pos-service-order-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

const respond = (operation, status = 200) => asyncHandler(async (request, response) => {
  const result = await operation(request);
  response.status(status).json(successResponse(result));
});

export const listTickets = respond((request) => posServiceOrderService.listTickets(request.branchIds));
export const getTicketReport = respond((request) =>
  posServiceOrderService.getTicketReport(request.validatedQuery.view, request.branchIds));
export const listInstructionTemplates = respond(() => posServiceOrderService.listInstructionTemplates());
export const createInstructionTemplate = respond((request) =>
  posServiceOrderService.createInstructionTemplate(request.body, request.user), 201);
export const updateInstructionTemplate = respond((request) =>
  posServiceOrderService.updateInstructionTemplate(request.params.id, request.body, request.user));
export const createTicket = respond((request) => posServiceOrderService.createTicket(request.body, request.user, request.branchIds), 201);
export const updateTicket = respond((request) => posServiceOrderService.updateTicket(request.params.id, request.body, request.branchIds));
export const decideTicketConfiguration = respond((request) =>
  posServiceOrderService.decideTicketConfiguration(request.params.id, request.body, request.user, request.branchIds));
export const listTicketSteps = respond((request) => posServiceOrderService.listTicketSteps(request.params.id, request.branchIds));
export const addTicketStep = respond((request) =>
  posServiceOrderService.addTicketStep(request.params.id, request.body, request.branchIds), 201);
export const updateTicketStep = respond((request) =>
  posServiceOrderService.updateTicketStep(request.params.id, request.body, request.branchIds));

export const listRentals = respond((request) => posServiceOrderService.listRentals(request.branchIds));
export const createRental = respond((request) =>
  posServiceOrderService.createRental(request.body, request.user, request.branchIds), 201);
export const returnRental = respond((request) =>
  posServiceOrderService.returnRental(request.params.id, request.body, request.user, request.branchIds));

export const listLayaways = respond((request) => posServiceOrderService.listLayaways(request.branchIds));
export const createLayaway = respond((request) =>
  posServiceOrderService.createLayaway(request.body, request.user, request.branchIds), 201);
export const recordLayawayPayment = respond((request) =>
  posServiceOrderService.recordLayawayPayment(request.params.id, request.body, request.user, request.branchIds), 201);
export const updateLayawayStatus = respond((request) =>
  posServiceOrderService.updateLayawayStatus(request.params.id, request.body.status, request.branchIds));

export const listSpecialOrders = respond(() => posServiceOrderService.listSpecialOrders());
export const createSpecialOrder = respond((request) =>
  posServiceOrderService.createSpecialOrder(request.body, request.user), 201);
export const updateSpecialOrder = respond((request) =>
  posServiceOrderService.updateSpecialOrder(request.params.id, request.body, request.user));
