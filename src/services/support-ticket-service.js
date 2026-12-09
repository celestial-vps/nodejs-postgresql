import { randomUUID } from 'node:crypto';
import { SupportTicketRepository } from '../repositories/support-ticket-repository.js';
import { getLinkableSupportArticle } from './support-knowledge-service.js';
import { AppError } from '../utils/errors.js';

const repository = new SupportTicketRepository();

export function createSupportTicketService(ticketRepository = repository, knowledgeService = { getLinkableArticle: getLinkableSupportArticle }) {
  function assertCanAccess(ticket, user) {
    if (!ticket || (user.role !== 'admin' && ticket.requesterId !== user.id)) {
      throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
    }
  }

  return {
    async createSupportTicket(user, { subject, message, articleId }) {
      if (articleId) await knowledgeService.getLinkableArticle(user, articleId);
      return ticketRepository.create({
        id: randomUUID(),
        requesterId: user.id,
        subject: subject.trim(),
        message: message.trim(),
        messageId: randomUUID(),
        articleId: articleId || null
      });
    },

    listSupportTickets(user, { page, limit, status }) {
      return ticketRepository.list({
        userId: user.id,
        isAdmin: user.role === 'admin',
        status,
        limit,
        offset: (page - 1) * limit
      });
    },

    async listSupportTicketMessages(user, ticketId) {
      const ticket = await ticketRepository.findTicket(ticketId);
      assertCanAccess(ticket, user);
      return ticketRepository.listMessages(ticketId);
    },

    async addSupportTicketMessage(user, ticketId, message) {
      const result = await ticketRepository.addMessage({
        id: randomUUID(),
        ticketId,
        authorId: user.id,
        message: message.trim(),
        isAdmin: user.role === 'admin'
      });
      assertCanAccess(result?.ticket, user);
      if (result.blocked) {
        throw new AppError(409, 'SUPPORT_TICKET_CLOSED', 'Tiket sudah ditutup dan tidak menerima pesan baru');
      }
      return result.message;
    },

    async setSupportTicketStatus(ticketId, status) {
      const ticket = await ticketRepository.updateStatus(ticketId, status);
      if (!ticket) throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
      return ticket;
    }
  };
}

const service = createSupportTicketService();
export const createSupportTicket = (...args) => service.createSupportTicket(...args);
export const listSupportTickets = (...args) => service.listSupportTickets(...args);
export const listSupportTicketMessages = (...args) => service.listSupportTicketMessages(...args);
export const addSupportTicketMessage = (...args) => service.addSupportTicketMessage(...args);
export const setSupportTicketStatus = (...args) => service.setSupportTicketStatus(...args);
