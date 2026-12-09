import {
  addSupportTicketMessage,
  createSupportTicket,
  listSupportTicketMessages,
  listSupportTickets,
  setSupportTicketStatus
} from '../services/support-ticket-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const createTicket = asyncHandler(async (request, response) => {
  response.status(201).json({ data: await createSupportTicket(request.user, request.body) });
});

export const listTickets = asyncHandler(async (request, response) => {
  const result = await listSupportTickets(request.user, request.validatedQuery);
  response.json({ data: result.data, pagination: {
    page: request.validatedQuery.page,
    limit: request.validatedQuery.limit,
    total: result.total
  } });
});

export const listTicketMessages = asyncHandler(async (request, response) => {
  response.json({ data: await listSupportTicketMessages(request.user, request.params.id) });
});

export const addTicketMessage = asyncHandler(async (request, response) => {
  response.status(201).json({
    data: await addSupportTicketMessage(request.user, request.params.id, request.body.message)
  });
});

export const updateTicketStatus = asyncHandler(async (request, response) => {
  response.json({ data: await setSupportTicketStatus(request.params.id, request.body.status) });
});
