import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import {
  addSupportTicketMessage,
  createSupportTicket,
  listSupportTicketMessages,
  listSupportTickets,
  setSupportTicketStatus,
  assignSupportTicket,
  listSupportTicketEvents,
  listSupportAgents,
  listSupportRequesters,
  markSupportTicketRead,
  getSupportTicketReadState,
  getSupportTicketAttachment,
  listChatContacts,
  startContactConversation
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
  response.json({ data: await setSupportTicketStatus(request.params.id, request.body.status, request.user.id) });
});

export const assignTicket = asyncHandler(async (request, response) => {
  response.json({ data: await assignSupportTicket(request.params.id, request.body.assignedTo, request.user.id) });
});

export const getTicketEvents = asyncHandler(async (request, response) => {
  response.json({ data: await listSupportTicketEvents(request.user, request.params.id) });
});

export const getSupportAgents = asyncHandler(async (request, response) => {
  response.json({ data: await listSupportAgents(request.user) });
});

export const getSupportRequesters = asyncHandler(async (request, response) => {
  response.json({ data: await listSupportRequesters(request.user) });
});

export const getChatContacts = asyncHandler(async (request, response) => {
  response.json({ data: await listChatContacts(request.user, request.validatedQuery.search) });
});

export const createContactConversation = asyncHandler(async (request, response) => {
  response.status(201).json({ data: await startContactConversation(request.user, request.body.contactId) });
});

export const getTicketReadState = asyncHandler(async (request, response) => {
  response.json({ data: await getSupportTicketReadState(request.user, request.params.id) });
});

export const markTicketRead = asyncHandler(async (request, response) => {
  response.json({ data: await markSupportTicketRead(request.user, request.params.id) });
});

export const addTicketAttachment = asyncHandler(async (request, response) => {
  if (!request.file) throw new AppError(400, 'SUPPORT_ATTACHMENT_REQUIRED', 'Pilih lampiran terlebih dahulu');
  const signatures = {
    'application/pdf': Buffer.from('%PDF'),
    'image/jpeg': Buffer.from([0xff, 0xd8, 0xff]),
    'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'image/webp': Buffer.from('RIFF')
  };
  const signature = signatures[request.file.mimetype];
  if (!signature || !request.file.buffer.subarray(0, signature.length).equals(signature)) {
    throw new AppError(400, 'INVALID_SUPPORT_ATTACHMENT_CONTENT', 'Isi file tidak cocok dengan tipe lampiran');
  }
  const extension = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[request.file.mimetype];
  const directory = join(config.hrDocumentsDir, 'support-tickets');
  const filename = `${randomUUID()}${extension}`;
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, filename), request.file.buffer, { flag: 'wx' });
  try {
    const data = await addSupportTicketMessage(request.user, request.params.id, request.body.message ?? '', {
      url: `/api/v1/chat/tickets/${request.params.id}/attachments/${filename}`,
      name: request.file.originalname.slice(0, 255) || filename,
      mimeType: request.file.mimetype,
      size: request.file.size
    });
    response.status(201).json({ data });
  } catch (error) {
    await unlink(join(directory, filename)).catch(() => undefined);
    throw error;
  }
});

export const downloadTicketAttachment = asyncHandler(async (request, response) => {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/i.test(request.params.filename)) {
    throw new AppError(404, 'SUPPORT_ATTACHMENT_NOT_FOUND', 'Lampiran tidak ditemukan');
  }
  const attachment = await getSupportTicketAttachment(request.user, request.params.id, request.params.filename);
  const filePath = join(config.hrDocumentsDir, 'support-tickets', request.params.filename);
  response.set('Content-Type', attachment.mimeType);
  const safeFilename = attachment.name.replace(/[^\w.-]/g, '_');
  response.set('Content-Disposition', `inline; filename="${safeFilename}"`);
  response.sendFile(filePath);
});
