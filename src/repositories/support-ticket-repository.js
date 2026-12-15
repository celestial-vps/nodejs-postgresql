import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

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
      const [ticket] = await sequelize.query(`INSERT INTO support_tickets(id,requester_id,subject,assigned_to,response_due_at)
        VALUES($id,$requesterId,$subject,$authorId,NULL)
        RETURNING id,requester_id AS "requesterId",subject,status,assigned_to AS "assignedTo",created_at AS "createdAt",updated_at AS "updatedAt"`,
        { bind: { id, requesterId, subject, authorId }, transaction, type: QueryTypes.SELECT });
      const [firstMessage] = await sequelize.query(`INSERT INTO support_ticket_messages(id,ticket_id,author_id,message)
        VALUES($messageId,$id,$authorId,$message)
        RETURNING id,ticket_id AS "ticketId",author_id AS "authorId",message,created_at AS "createdAt"`,
        { bind: { messageId, id, authorId, message }, transaction, type: QueryTypes.SELECT });
      return { ...ticket, messages: [firstMessage] };
    });
  }

  async create({ id, requesterId, subject, message, messageId, articleId = null }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await sequelize.query(
        `INSERT INTO support_tickets (id, requester_id, subject, article_id)
         VALUES ($id, $requesterId, $subject, $articleId)
         RETURNING id, requester_id AS "requesterId", subject, status,
                   article_id AS "articleId",
                   assigned_to AS "assignedTo", response_due_at AS "responseDueAt",
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        {
          bind: { id, requesterId, subject, articleId },
          transaction,
          type: QueryTypes.SELECT
        }
      );
      const [firstMessage] = await sequelize.query(
        `INSERT INTO support_ticket_messages (id, ticket_id, author_id, message)
         VALUES ($id, $ticketId, $authorId, $message)
         RETURNING id, ticket_id AS "ticketId", author_id AS "authorId",
                   message, created_at AS "createdAt"`,
        {
          bind: { id: messageId, ticketId: id, authorId: requesterId, message },
          transaction,
          type: QueryTypes.SELECT
        }
      );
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
        `SELECT count(*)::int AS total FROM support_tickets t ${where}`,
        { bind, type: QueryTypes.SELECT }
      )
    ]);
    return { data: tickets, total: countRows[0]?.total ?? 0 };
  }

  async findTicket(id, transaction) {
    const [ticket] = await sequelize.query(
        `SELECT id, requester_id AS "requesterId", subject, status,
              assigned_to AS "assignedTo", response_due_at AS "responseDueAt",
              article_id AS "articleId",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM support_tickets WHERE id = $id ${transaction ? 'FOR UPDATE' : ''}`,
      { bind: { id }, transaction, type: QueryTypes.SELECT }
    );
    return ticket ?? null;
  }

  listMessages(ticketId) {
    return sequelize.query(
      `SELECT m.id, m.ticket_id AS "ticketId", m.author_id AS "authorId",
              u.name AS "authorName", m.message, m.attachment_url AS "attachmentUrl",
              m.attachment_name AS "attachmentName", m.attachment_mime AS "attachmentMime",
              m.attachment_size AS "attachmentSize", m.created_at AS "createdAt"
       FROM support_ticket_messages m
       JOIN users u ON u.id = m.author_id
       WHERE m.ticket_id = $ticketId
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 500`,
      { bind: { ticketId }, type: QueryTypes.SELECT }
    );
  }

  async findAttachment(ticketId, filename) {
    const rows = await sequelize.query(`SELECT attachment_mime AS "mimeType",attachment_name AS "name" FROM support_ticket_messages WHERE ticket_id=$ticketId AND attachment_url=$url LIMIT 1`, { bind: { ticketId, url: `/api/v1/chat/tickets/${ticketId}/attachments/${filename}` }, type: QueryTypes.SELECT });
    return rows[0] ?? null;
  }

  async addMessage({ id, ticketId, authorId, message, isAdmin, isSupport = false, attachment = null }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await sequelize.query(
        `SELECT id, requester_id AS "requesterId", assigned_to AS "assignedTo", status
         FROM support_tickets WHERE id = $ticketId FOR UPDATE`,
        { bind: { ticketId }, transaction, type: QueryTypes.SELECT }
      );
      if (!ticket || (!isAdmin && ticket.requesterId !== authorId && !(isSupport && ticket.assignedTo === authorId))) return null;
      if (ticket.status === 'closed') return { ticket, blocked: true };
      const [entry] = await sequelize.query(
        `INSERT INTO support_ticket_messages (id, ticket_id, author_id, message, attachment_url, attachment_name, attachment_mime, attachment_size)
         VALUES ($id, $ticketId, $authorId, $message, $attachmentUrl, $attachmentName, $attachmentMime, $attachmentSize)
         RETURNING id, ticket_id AS "ticketId", author_id AS "authorId",
                   message, attachment_url AS "attachmentUrl", attachment_name AS "attachmentName",
                   attachment_mime AS "attachmentMime", attachment_size AS "attachmentSize", created_at AS "createdAt"`,
        { bind: { id, ticketId, authorId, message, attachmentUrl: attachment?.url ?? null, attachmentName: attachment?.name ?? null, attachmentMime: attachment?.mimeType ?? null, attachmentSize: attachment?.size ?? null }, transaction, type: QueryTypes.SELECT }
      );
      await sequelize.query(
        `UPDATE support_tickets SET updated_at = now(),
           status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
           response_due_at = CASE WHEN $isAdmin THEN NULL ELSE now() + interval '24 hours' END,
           sla_notified_at = NULL
         WHERE id = $ticketId`,
        { bind: { ticketId, isAdmin }, transaction }
      );
      return { ticket, message: entry, blocked: false };
    });
  }

  updateStatus(id, status) {
    return sequelize.query(
      `UPDATE support_tickets
       SET status = $status, updated_at = now()
       WHERE id = $id
       RETURNING id, requester_id AS "requesterId", subject, status,
                 assigned_to AS "assignedTo", response_due_at AS "responseDueAt",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      { bind: { id, status }, type: QueryTypes.SELECT }
    ).then((rows) => rows[0] ?? null);
  }

  async assign(id, assignedTo, actorId) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await sequelize.query('SELECT assigned_to AS "assignedTo" FROM support_tickets WHERE id=$id FOR UPDATE', { bind: { id }, transaction, type: QueryTypes.SELECT });
      if (!ticket) return null;
      await sequelize.query('UPDATE support_tickets SET assigned_to=$assignedTo, updated_at=now() WHERE id=$id', { bind: { id, assignedTo }, transaction });
      await sequelize.query(`INSERT INTO support_ticket_events (id,ticket_id,actor_id,event_type,details) VALUES ($eventId,$id,$actorId,$eventType,$details)`, { bind: { eventId: randomUUID(), id, actorId, eventType: assignedTo ? 'assigned' : 'unassigned', details: JSON.stringify({ previousAssigneeId: ticket.assignedTo, assignedTo }) }, transaction });
      return this.findTicket(id, transaction);
    });
  }

  async recordStatusEvent(id, actorId, previousStatus, status) {
    await sequelize.query(`INSERT INTO support_ticket_events (id,ticket_id,actor_id,event_type,details) VALUES ($eventId,$id,$actorId,'status_changed',$details)`, { bind: { eventId: randomUUID(), id, actorId, details: JSON.stringify({ previousStatus, status }) } });
  }

  async recordSlaEvent(id) {
    await sequelize.query(`INSERT INTO support_ticket_events (id,ticket_id,event_type,details) VALUES ($eventId,$id,'sla_overdue','{}'::jsonb)`, { bind: { eventId: randomUUID(), id } });
  }

  async listEvents(ticketId) {
    return sequelize.query(`SELECT e.id,e.ticket_id AS "ticketId",e.actor_id AS "actorId",u.name AS "actorName",e.event_type AS "eventType",e.details,e.created_at AS "createdAt" FROM support_ticket_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.ticket_id=$ticketId ORDER BY e.created_at DESC LIMIT 200`, { bind: { ticketId }, type: QueryTypes.SELECT });
  }

  async markRead(ticketId, userId) {
    await sequelize.query(`INSERT INTO support_ticket_reads(ticket_id,user_id,last_read_at) VALUES($ticketId,$userId,now()) ON CONFLICT(ticket_id,user_id) DO UPDATE SET last_read_at=now()`, { bind: { ticketId, userId } });
    return sequelize.query(`SELECT last_read_at AS "readAt" FROM support_ticket_reads WHERE ticket_id=$ticketId AND user_id=$userId`, { bind: { ticketId, userId }, type: QueryTypes.SELECT }).then(rows => rows[0]);
  }

  async listAgents() {
    return sequelize.query(`SELECT id,name,email FROM users WHERE active=true AND role IN ('admin','support') ORDER BY name`, { type: QueryTypes.SELECT });
  }

  async listRequesters() {
    return sequelize.query(`SELECT DISTINCT u.id,u.name FROM support_tickets t JOIN users u ON u.id=t.requester_id ORDER BY u.name`, { type: QueryTypes.SELECT });
  }

  async getLastReadByOther(ticketId, userId) {
    const rows = await sequelize.query(`SELECT max(last_read_at) AS "readAt" FROM support_ticket_reads WHERE ticket_id=$ticketId AND user_id <> $userId`, { bind: { ticketId, userId }, type: QueryTypes.SELECT });
    return rows[0]?.readAt ?? null;
  }

  async claimOverdue(now) {
    return sequelize.query(`UPDATE support_tickets SET sla_notified_at=$now WHERE id IN (SELECT id FROM support_tickets WHERE status IN ('open','in_progress') AND response_due_at <= $now AND sla_notified_at IS NULL LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING id,requester_id AS "requesterId",assigned_to AS "assignedTo",subject`, { bind: { now }, type: QueryTypes.SELECT });
  }
}
