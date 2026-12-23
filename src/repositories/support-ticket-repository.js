import { randomUUID } from 'node:crypto';
import { QueryTypes, Op, Transaction, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { SupportTicket, SupportTicketEvent, SupportTicketMessage, SupportTicketRead, User } from '../config/models.js';
import { insertReturning, updateReturning } from './model-rows.js';

export class SupportTicketRepository {
  async listChatContacts({ search = '', userId }) {
    return sequelize.query(`
      SELECT u.id AS "contactId",u.name AS "contactName",COALESCE(u.phone,c.phone) AS "contactPhone",u.role AS "contactRole",
             t.id AS "ticketId",t.subject,t.status,t.updated_at AS "ticketUpdatedAt",
             latest.message AS "latestMessage",latest.created_at AS "latestMessageAt",
             COALESCE(unread.total,0)::int AS "unreadCount"
      FROM users u
      LEFT JOIN customers c ON c.user_id=u.id
      LEFT JOIN LATERAL (
        SELECT st.* FROM support_tickets st WHERE st.requester_id=u.id
        ORDER BY st.updated_at DESC LIMIT 1
      ) t ON true
      LEFT JOIN LATERAL (
        SELECT m.message,m.created_at FROM support_ticket_messages m WHERE m.ticket_id=t.id
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) latest ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS total FROM support_ticket_messages m
        LEFT JOIN support_ticket_reads r ON r.ticket_id=m.ticket_id AND r.user_id=$userId
        WHERE m.ticket_id=t.id AND m.author_id<>$userId AND m.created_at>COALESCE(r.last_read_at,'-infinity'::timestamptz)
      ) unread ON true
      WHERE u.active=true AND u.role IN ('customer','salesman')
        AND ($search='' OR u.name ILIKE $pattern OR COALESCE(u.phone,'') ILIKE $pattern OR u.email ILIKE $pattern)
      ORDER BY COALESCE(latest.created_at,t.updated_at,u.updated_at) DESC,u.name ASC`, { bind: { search, pattern: `%${search}%`, userId }, type: QueryTypes.SELECT });
  }

  async createContactConversation({ id, requesterId, authorId, subject, message, messageId }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await insertReturning(SupportTicket, { id, requesterId, subject, assignedTo: authorId, responseDueAt: null }, { transaction },
        ['id', 'requesterId', 'subject', 'status', 'assignedTo', 'createdAt', 'updatedAt']);
      const [firstMessage] = await insertReturning(SupportTicketMessage, { id: messageId, ticketId: id, authorId, message }, { transaction },
        ['id', 'ticketId', 'authorId', 'message', 'createdAt']);
      return { ...ticket, messages: [firstMessage] };
    });
  }

  async create({ id, requesterId, subject, message, messageId, articleId = null }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await insertReturning(SupportTicket, { id, requesterId, subject, articleId }, { transaction },
        ['id', 'requesterId', 'subject', 'status', 'articleId', 'assignedTo', 'responseDueAt', 'createdAt', 'updatedAt']);
      const [firstMessage] = await insertReturning(SupportTicketMessage, { id: messageId, ticketId: id, authorId: requesterId, message }, { transaction },
        ['id', 'ticketId', 'authorId', 'message', 'createdAt']);
      return { ...ticket, messages: [firstMessage] };
    });
  }

  async list({ userId, isAdmin, isSupport, status, limit, offset, search, requesterId, assignedTo, from, to }) {
    const filters = [];
    const bind = { limit, offset };
    if (isSupport && !isAdmin) {
      filters.push('(t.requester_id = $userId OR t.assigned_to = $userId)');
      bind.userId = userId;
    } else if (!isAdmin) {
      filters.push('t.requester_id = $userId');
      bind.userId = userId;
    }
    if (status && status !== 'all') {
      filters.push('t.status = $status');
      bind.status = status;
    }
    if (search) { filters.push('(t.subject ILIKE $search OR u.name ILIKE $search OR EXISTS (SELECT 1 FROM support_ticket_messages sm WHERE sm.ticket_id=t.id AND sm.message ILIKE $search))'); bind.search = `%${search}%`; }
    if (isAdmin && requesterId) { filters.push('t.requester_id = $filterRequesterId'); bind.filterRequesterId = requesterId; }
    if (isAdmin && assignedTo) { filters.push('t.assigned_to = $assignedTo'); bind.assignedTo = assignedTo; }
    if (from) { filters.push('t.created_at >= $from::date'); bind.from = from; }
    if (to) { filters.push("t.created_at < ($to::date + interval '1 day')"); bind.to = to; }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [tickets, countRows] = await Promise.all([
      sequelize.query(
        `SELECT t.id, t.requester_id AS "requesterId", u.name AS "requesterName",
                t.subject, t.status, t.created_at AS "createdAt",
                t.updated_at AS "updatedAt", t.assigned_to AS "assignedTo",
                assignee.name AS "assigneeName", t.response_due_at AS "responseDueAt",
                t.article_id AS "articleId", a.title AS "articleTitle",
                (SELECT m.message FROM support_ticket_messages m
                 WHERE m.ticket_id = t.id
                 ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS "latestMessage"
         FROM support_tickets t
         JOIN users u ON u.id = t.requester_id
         LEFT JOIN users assignee ON assignee.id = t.assigned_to
         LEFT JOIN support_knowledge_articles a ON a.id = t.article_id
         ${where}
         ORDER BY t.updated_at DESC, t.id DESC
         LIMIT $limit OFFSET $offset`,
        { bind, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT count(*)::int AS total FROM support_tickets t JOIN users u ON u.id = t.requester_id ${where}`,
        { bind, type: QueryTypes.SELECT }
      )
    ]);
    return { data: tickets, total: countRows[0]?.total ?? 0 };
  }

  /** The ticket, locked for update when called inside a transaction; null when it does not exist. */
  async findTicket(id, transaction) {
    return SupportTicket.findOne({
      attributes: ['id', 'requesterId', 'subject', 'status', 'assignedTo', 'responseDueAt', 'articleId', 'createdAt', 'updatedAt'],
      where: { id },
      ...(transaction ? { lock: true, transaction } : {}),
      raw: true
    });
  }

  listMessages(ticketId) {
    return SupportTicketMessage.findAll({
      attributes: ['id', 'ticketId', 'authorId', [col('author.name'), 'authorName'], 'message', 'attachmentUrl', 'attachmentName', 'attachmentMime', 'attachmentSize', 'createdAt'],
      include: [{ model: User, as: 'author', attributes: [], required: true }],
      where: { ticketId },
      order: [['createdAt', 'ASC'], ['id', 'ASC']],
      limit: 500,
      raw: true
    });
  }

  async findAttachment(ticketId, filename) {
    return SupportTicketMessage.findOne({
      attributes: [['attachment_mime', 'mimeType'], ['attachment_name', 'name']],
      where: { ticketId, attachmentUrl: `/api/v1/chat/tickets/${ticketId}/attachments/${filename}` },
      raw: true
    });
  }

  async addMessage({ id, ticketId, authorId, message, isAdmin, isSupport = false, attachment = null }) {
    return sequelize.transaction(async (transaction) => {
      const ticket = await SupportTicket.findOne({
        attributes: ['id', 'requesterId', 'assignedTo', 'status'], where: { id: ticketId }, lock: true, raw: true, transaction
      });
      if (!ticket || (!isAdmin && ticket.requesterId !== authorId && !(isSupport && ticket.assignedTo === authorId))) return null;
      if (ticket.status === 'closed') return { ticket, blocked: true };
      const [entry] = await insertReturning(SupportTicketMessage, {
        id, ticketId, authorId, message,
        attachmentUrl: attachment?.url ?? null, attachmentName: attachment?.name ?? null,
        attachmentMime: attachment?.mimeType ?? null, attachmentSize: attachment?.size ?? null
      }, { transaction }, ['id', 'ticketId', 'authorId', 'message', 'attachmentUrl', 'attachmentName', 'attachmentMime', 'attachmentSize', 'createdAt']);
      // A reply reopens a resolved ticket; a customer message restarts the 24-hour response clock.
      await SupportTicket.update({
        status: ticket.status === 'resolved' ? 'open' : ticket.status,
        responseDueAt: isAdmin ? null : new Date(Date.now() + 24 * 60 * 60 * 1000),
        slaNotifiedAt: null
      }, { where: { id: ticketId }, transaction });
      return { ticket, message: entry, blocked: false };
    });
  }

  updateStatus(id, status) {
    return updateReturning(SupportTicket, { status }, { where: { id } },
      ['id', 'requesterId', 'subject', 'status', 'assignedTo', 'responseDueAt', 'createdAt', 'updatedAt']).then((rows) => rows[0] ?? null);
  }

  async assign(id, assignedTo, actorId) {
    return sequelize.transaction(async (transaction) => {
      const ticket = await SupportTicket.findOne({ attributes: ['assignedTo'], where: { id }, lock: true, raw: true, transaction });
      if (!ticket) return null;
      await SupportTicket.update({ assignedTo }, { where: { id }, transaction });
      await SupportTicketEvent.create({
        id: randomUUID(), ticketId: id, actorId, eventType: assignedTo ? 'assigned' : 'unassigned',
        details: { previousAssigneeId: ticket.assignedTo, assignedTo }
      }, { transaction });
      return this.findTicket(id, transaction);
    });
  }

  async recordStatusEvent(id, actorId, previousStatus, status) {
    await SupportTicketEvent.create({ id: randomUUID(), ticketId: id, actorId, eventType: 'status_changed', details: { previousStatus, status } });
  }

  async recordSlaEvent(id) {
    await SupportTicketEvent.create({ id: randomUUID(), ticketId: id, eventType: 'sla_overdue', details: {} });
  }

  async listEvents(ticketId) {
    return SupportTicketEvent.findAll({
      attributes: ['id', 'ticketId', 'actorId', [col('actor.name'), 'actorName'], 'eventType', 'details', 'createdAt'],
      include: [{ model: User, as: 'actor', attributes: [], required: false }],
      where: { ticketId },
      order: [['createdAt', 'DESC']],
      limit: 200,
      raw: true
    });
  }

  async markRead(ticketId, userId) {
    await SupportTicketRead.bulkCreate([{ ticketId, userId, lastReadAt: fn('now') }], {
      conflictAttributes: ['ticketId', 'userId'], updateOnDuplicate: ['lastReadAt']
    });
    return SupportTicketRead.findOne({ attributes: [['last_read_at', 'readAt']], where: { ticketId, userId }, raw: true });
  }

  async listAgents() {
    return User.findAll({ attributes: ['id', 'name', 'email'], where: { active: true, role: ['admin', 'support'] }, order: [['name', 'ASC']], raw: true });
  }

  /** Users who requested at least one ticket. */
  async listRequesters() {
    return User.findAll({
      attributes: ['id', 'name'],
      include: [{ model: SupportTicket, as: 'requestedTickets', attributes: [], required: true }],
      group: ['User.id', 'User.name'],
      order: [['name', 'ASC']],
      raw: true
    });
  }

  async getLastReadByOther(ticketId, userId) {
    return (await SupportTicketRead.max('lastReadAt', { where: { ticketId, userId: { [Op.ne]: userId } } })) ?? null;
  }

  /**
   * Claims up to 100 open tickets past their response deadline that were not notified yet, marking them notified at
   * `now`. Rows are locked with SKIP LOCKED in one transaction so concurrent workers claim disjoint tickets.
   */
  async claimOverdue(now) {
    return sequelize.transaction(async (transaction) => {
      const due = await SupportTicket.findAll({
        attributes: ['id', 'requesterId', 'assignedTo', 'subject'],
        where: { status: ['open', 'in_progress'], responseDueAt: { [Op.lte]: now }, slaNotifiedAt: null },
        limit: 100,
        lock: Transaction.LOCK.UPDATE,
        skipLocked: true,
        raw: true,
        transaction
      });
      if (due.length) await SupportTicket.update({ slaNotifiedAt: now }, { where: { id: due.map((ticket) => ticket.id) }, silent: true, transaction });
      return due;
    });
  }
}
