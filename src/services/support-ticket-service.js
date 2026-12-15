import { randomUUID } from 'node:crypto';
import { SupportTicketRepository } from '../repositories/support-ticket-repository.js';
import { getLinkableSupportArticle } from './support-knowledge-service.js';
import { AppError } from '../utils/errors.js';
import { User, UserNotification } from '../config/models.js';
import { logger } from '../config/logger.js';

const repository = new SupportTicketRepository();
let publishTicketMessage = () => {};
let publishTicketEvent = () => {};

export function setSupportTicketMessagePublisher(publisher) {
  publishTicketMessage = typeof publisher === 'function' ? publisher : () => {};
}

export function setSupportTicketEventPublisher(publisher) {
  publishTicketEvent = typeof publisher === 'function' ? publisher : () => {};
}

async function notifyUsers(userIds, { ticketId, title, body }) {
  const recipients = [...new Set(userIds.filter(Boolean))];
  if (!recipients.length) return;
  try {
    const notifications = await Promise.all(recipients.map(async (userId) => {
      const notification = await UserNotification.create({ userId, category: 'support', title, body, data: { ticketId } });
      publishTicketEvent({ userId, event: 'notification:created', data: notification.toJSON() });
      return notification;
    }));
    return notifications;
  } catch (error) {
    logger.error({ err: error, ticketId }, 'support ticket notification failed');
  }
}

export function createSupportTicketService(ticketRepository = repository, knowledgeService = { getLinkableArticle: getLinkableSupportArticle }) {
  const notify = ticketRepository === repository ? notifyUsers : async () => {};
  function assertCanAccess(ticket, user) {
    if (!ticket || (user.role !== 'admin' && ticket.requesterId !== user.id && ticket.assignedTo !== user.id)) {
      throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
    }
  }

  return {
    async createSupportTicket(user, { subject, message, articleId }) {
      if (articleId) await knowledgeService.getLinkableArticle(user, articleId);
      const ticket = await ticketRepository.create({
        id: randomUUID(),
        requesterId: user.id,
        subject: subject.trim(),
        message: message.trim(),
        messageId: randomUUID(),
        articleId: articleId || null
      });
      const admins = ticketRepository === repository ? await User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] }) : [];
      await notify(admins.map(({ id }) => id), { ticketId: ticket.id, title: 'Tiket dukungan baru', body: `${user.name} membuat tiket: ${subject.trim()}` });
      return ticket;
    },

    listSupportTickets(user, query) {
      const { page, limit, status } = query;
      return ticketRepository.list({
        userId: user.id,
        isAdmin: user.role === 'admin',
        isSupport: user.role === 'support',
        status,
        limit,
        offset: (page - 1) * limit,
        ...query
      });
    },

    async listSupportTicketMessages(user, ticketId) {
      const ticket = await ticketRepository.findTicket(ticketId);
      assertCanAccess(ticket, user);
      return ticketRepository.listMessages(ticketId);
    },

    async addSupportTicketMessage(user, ticketId, message, attachment = null) {
      const result = await ticketRepository.addMessage({
        id: randomUUID(),
        ticketId,
        authorId: user.id,
        message: message.trim(),
        isAdmin: user.role === 'admin',
        isSupport: user.role === 'support',
        attachment
      });
      assertCanAccess(result?.ticket, user);
      if (result.blocked) {
        throw new AppError(409, 'SUPPORT_TICKET_CLOSED', 'Tiket sudah ditutup dan tidak menerima pesan baru');
      }
      publishTicketMessage({ ticketId, message: { ...result.message, authorName: user.name } });
      const recipients = ['admin', 'support'].includes(user.role)
        ? [result.ticket.requesterId]
        : result.ticket.assignedTo
          ? [result.ticket.assignedTo]
          : (await User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] })).map(({ id }) => id);
      const messagePreview = message.trim() || `Mengirim lampiran: ${attachment?.name ?? 'file'}`;
      await notify(recipients, { ticketId, title: 'Pesan tiket dukungan', body: `${user.name}: ${messagePreview.slice(0, 400)}` });
      return result.message;
    },

    async setSupportTicketStatus(ticketId, status, actorId) {
      const before = await ticketRepository.findTicket(ticketId);
      const ticket = await ticketRepository.updateStatus(ticketId, status);
      if (!ticket) throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
      if (before && before.status !== status) await ticketRepository.recordStatusEvent(ticketId, actorId, before.status, status);
      publishTicketEvent({ ticketId, event: 'support-ticket:status', data: ticket });
      return ticket;
    },

    async assignSupportTicket(ticketId, assignedTo, actorId) {
      if (assignedTo) {
        const agent = await User.findOne({ where: { id: assignedTo, active: true, role: ['admin', 'support'] } });
        if (!agent) throw new AppError(404, 'SUPPORT_AGENT_NOT_FOUND', 'Admin atau petugas dukungan tidak ditemukan');
      }
      const ticket = await ticketRepository.assign(ticketId, assignedTo, actorId);
      if (!ticket) throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
      publishTicketEvent({ ticketId, event: 'support-ticket:assignment', data: ticket });
      if (assignedTo) await notify([assignedTo], { ticketId, title: 'Tiket ditugaskan kepada Anda', body: ticket.subject });
      return ticket;
    },

    async listSupportTicketEvents(user, ticketId) {
      await this.listSupportTicketMessages(user, ticketId);
      return ticketRepository.listEvents(ticketId);
    },

    async listSupportAgents(user) {
      if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang dapat melihat daftar petugas');
      return ticketRepository.listAgents();
    },

    async listSupportRequesters(user) {
      if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang dapat melihat daftar pemilik tiket');
      return ticketRepository.listRequesters();
    },

    async listChatContacts(user, search = '') {
      if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang dapat membuka daftar kontak chat');
      return ticketRepository.listChatContacts({ search, userId: user.id });
    },

    async startContactConversation(user, contactId) {
      if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang dapat memulai percakapan');
      const contact = await User.findOne({ where: { id: contactId, active: true, role: ['customer', 'salesman'] }, attributes: ['id', 'name', 'phone', 'role'] });
      if (!contact) throw new AppError(404, 'CHAT_CONTACT_NOT_FOUND', 'Kontak tidak ditemukan');
      const ticket = await ticketRepository.createContactConversation({
        id: randomUUID(), requesterId: contact.id, authorId: user.id,
        subject: `Chat dengan ${contact.name}`, message: 'Percakapan dimulai oleh tim admin.', messageId: randomUUID()
      });
      await notify([contact.id], { ticketId: ticket.id, title: 'Pesan baru dari admin', body: 'Percakapan dukungan dimulai.' });
      return { ...ticket, contactName: contact.name, contactPhone: contact.phone, contactRole: contact.role };
    },

    async getSupportTicketReadState(user, ticketId) {
      const ticket = await ticketRepository.findTicket(ticketId);
      assertCanAccess(ticket, user);
      return { readAt: await ticketRepository.getLastReadByOther(ticketId, user.id) };
    },

    async getSupportTicketAttachment(user, ticketId, filename) {
      const ticket = await ticketRepository.findTicket(ticketId);
      assertCanAccess(ticket, user);
      const attachment = await ticketRepository.findAttachment(ticketId, filename);
      if (!attachment) throw new AppError(404, 'SUPPORT_ATTACHMENT_NOT_FOUND', 'Lampiran tidak ditemukan');
      return attachment;
    },

    async markSupportTicketRead(user, ticketId) {
      const ticket = await ticketRepository.findTicket(ticketId);
      assertCanAccess(ticket, user);
      const result = await ticketRepository.markRead(ticketId, user.id);
      publishTicketEvent({ ticketId, event: 'support-ticket:read', data: { userId: user.id, readAt: result.readAt } });
      return result;
    },

    async processOverdueSupportTickets() {
      const rows = await ticketRepository.claimOverdue(new Date());
      for (const ticket of rows) {
        await ticketRepository.recordSlaEvent(ticket.id);
        const recipients = ticket.assignedTo
          ? [ticket.assignedTo]
          : (await User.findAll({ where: { role: 'admin', active: true }, attributes: ['id'] })).map(({ id }) => id);
        await notify(recipients, { ticketId: ticket.id, title: 'Tiket melewati target respons', body: ticket.subject });
        publishTicketEvent({ ticketId: ticket.id, event: 'support-ticket:sla-overdue', data: { ticketId: ticket.id } });
      }
      return rows.length;
    }
  };
}

const service = createSupportTicketService();
export const createSupportTicket = (...args) => service.createSupportTicket(...args);
export const listSupportTickets = (...args) => service.listSupportTickets(...args);
export const listSupportTicketMessages = (...args) => service.listSupportTicketMessages(...args);
export const addSupportTicketMessage = (...args) => service.addSupportTicketMessage(...args);
export const setSupportTicketStatus = (...args) => service.setSupportTicketStatus(...args);
export const assignSupportTicket = (...args) => service.assignSupportTicket(...args);
export const listSupportTicketEvents = (...args) => service.listSupportTicketEvents(...args);
export const listSupportAgents = (...args) => service.listSupportAgents(...args);
export const listSupportRequesters = (...args) => service.listSupportRequesters(...args);
export const listChatContacts = (...args) => service.listChatContacts(...args);
export const startContactConversation = (...args) => service.startContactConversation(...args);
export const getSupportTicketReadState = (...args) => service.getSupportTicketReadState(...args);
export const getSupportTicketAttachment = (...args) => service.getSupportTicketAttachment(...args);
export const markSupportTicketRead = (...args) => service.markSupportTicketRead(...args);
export const processOverdueSupportTickets = (...args) => service.processOverdueSupportTickets(...args);
