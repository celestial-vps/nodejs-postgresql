import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export class SupportTicketRepository {
  async create({ id, requesterId, subject, message, messageId, articleId = null }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await sequelize.query(
        `INSERT INTO support_tickets (id, requester_id, subject, article_id)
         VALUES ($id, $requesterId, $subject, $articleId)
         RETURNING id, requester_id AS "requesterId", subject, status,
                   article_id AS "articleId",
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

  async list({ userId, isAdmin, status, limit, offset }) {
    const filters = [];
    const bind = { limit, offset };
    if (!isAdmin) {
      filters.push('t.requester_id = $userId');
      bind.userId = userId;
    }
    if (status && status !== 'all') {
      filters.push('t.status = $status');
      bind.status = status;
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [tickets, countRows] = await Promise.all([
      sequelize.query(
        `SELECT t.id, t.requester_id AS "requesterId", u.name AS "requesterName",
                t.subject, t.status, t.created_at AS "createdAt",
                t.updated_at AS "updatedAt",
                t.article_id AS "articleId", a.title AS "articleTitle",
                (SELECT m.message FROM support_ticket_messages m
                 WHERE m.ticket_id = t.id
                 ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS "latestMessage"
         FROM support_tickets t
         JOIN users u ON u.id = t.requester_id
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
              u.name AS "authorName", m.message, m.created_at AS "createdAt"
       FROM support_ticket_messages m
       JOIN users u ON u.id = m.author_id
       WHERE m.ticket_id = $ticketId
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 500`,
      { bind: { ticketId }, type: QueryTypes.SELECT }
    );
  }

  async addMessage({ id, ticketId, authorId, message, isAdmin }) {
    return sequelize.transaction(async (transaction) => {
      const [ticket] = await sequelize.query(
        `SELECT id, requester_id AS "requesterId", status
         FROM support_tickets WHERE id = $ticketId FOR UPDATE`,
        { bind: { ticketId }, transaction, type: QueryTypes.SELECT }
      );
      if (!ticket || (!isAdmin && ticket.requesterId !== authorId)) return null;
      if (ticket.status === 'closed') return { ticket, blocked: true };
      const [entry] = await sequelize.query(
        `INSERT INTO support_ticket_messages (id, ticket_id, author_id, message)
         VALUES ($id, $ticketId, $authorId, $message)
         RETURNING id, ticket_id AS "ticketId", author_id AS "authorId",
                   message, created_at AS "createdAt"`,
        { bind: { id, ticketId, authorId, message }, transaction, type: QueryTypes.SELECT }
      );
      await sequelize.query(
        `UPDATE support_tickets SET updated_at = now(),
           status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END
         WHERE id = $ticketId`,
        { bind: { ticketId }, transaction }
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
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      { bind: { id, status }, type: QueryTypes.SELECT }
    ).then((rows) => rows[0] ?? null);
  }
}
