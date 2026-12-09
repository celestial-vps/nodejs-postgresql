import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export class SupportKnowledgeRepository {
  async list({ isAdmin, search, category, tag, status, limit, offset }) {
    const filters = [];
    const bind = { limit, offset };
    if (!isAdmin) {
      filters.push("a.status = 'published'");
    } else if (status && status !== 'all') {
      filters.push('a.status = $status');
      bind.status = status;
    }
    if (search) {
      filters.push('(a.title ILIKE $search OR a.summary ILIKE $search OR a.content ILIKE $search)');
      bind.search = `%${search}%`;
    }
    if (category) {
      filters.push('a.category = $category');
      bind.category = category;
    }
    if (tag) {
      filters.push('$tag = ANY(a.tags)');
      bind.tag = tag;
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const [articles, countRows] = await Promise.all([
      sequelize.query(
        `SELECT a.id, a.title, a.summary, a.category, a.tags, a.status,
                a.author_id AS "authorId", u.name AS "authorName",
                a.published_at AS "publishedAt", a.created_at AS "createdAt",
                a.updated_at AS "updatedAt"
         FROM support_knowledge_articles a
         LEFT JOIN users u ON u.id = a.author_id
         ${where}
         ORDER BY COALESCE(a.published_at, a.updated_at) DESC, a.id DESC
         LIMIT $limit OFFSET $offset`,
        { bind, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT count(*)::int AS total FROM support_knowledge_articles a ${where}`,
        { bind, type: QueryTypes.SELECT }
      )
    ]);
    return { data: articles, total: countRows[0]?.total ?? 0 };
  }

  async findById(id, { includeDraft = false } = {}) {
    const [article] = await sequelize.query(
      `SELECT a.id, a.title, a.summary, a.content, a.category, a.tags, a.status,
              a.author_id AS "authorId", u.name AS "authorName",
              a.published_at AS "publishedAt", a.created_at AS "createdAt",
              a.updated_at AS "updatedAt"
       FROM support_knowledge_articles a
       LEFT JOIN users u ON u.id = a.author_id
       WHERE a.id = $id AND ($includeDraft OR a.status = 'published')`,
      { bind: { id, includeDraft }, type: QueryTypes.SELECT }
    );
    return article ?? null;
  }

  listCategories({ isAdmin }) {
    return sequelize.query(
      `SELECT DISTINCT category FROM support_knowledge_articles
       WHERE $isAdmin OR status = 'published'
       ORDER BY category`,
      { bind: { isAdmin }, type: QueryTypes.SELECT }
    ).then((rows) => rows.map((row) => row.category));
  }

  async create({ id, title, summary, content, category, tags, status, authorId }) {
    const [article] = await sequelize.query(
      `INSERT INTO support_knowledge_articles
         (id, title, summary, content, category, tags, status, author_id, published_at)
       VALUES ($id, $title, $summary, $content, $category, $tags, $status, $authorId,
               CASE WHEN $status = 'published' THEN now() ELSE NULL END)
       RETURNING id, title, summary, content, category, tags, status,
                 author_id AS "authorId", published_at AS "publishedAt",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      { bind: { id, title, summary, content, category, tags, status, authorId }, type: QueryTypes.SELECT }
    );
    return article;
  }

  async update(id, values) {
    const columns = {
      title: 'title',
      summary: 'summary',
      content: 'content',
      category: 'category',
      tags: 'tags',
      status: 'status'
    };
    const assignments = [];
    const bind = { id };
    for (const [field, column] of Object.entries(columns)) {
      if (values[field] !== undefined) {
        assignments.push(`${column} = $${field}`);
        bind[field] = values[field];
      }
    }
    if (values.status !== undefined) {
      assignments.push("published_at = CASE WHEN $status = 'published' THEN COALESCE(published_at, now()) ELSE NULL END");
    }
    assignments.push('updated_at = now()');
    const [article] = await sequelize.query(
      `UPDATE support_knowledge_articles SET ${assignments.join(', ')}
       WHERE id = $id
       RETURNING id, title, summary, content, category, tags, status,
                 author_id AS "authorId", published_at AS "publishedAt",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      { bind, type: QueryTypes.SELECT }
    );
    return article ?? null;
  }

  async delete(id) {
    const [article] = await sequelize.query(
      `DELETE FROM support_knowledge_articles WHERE id = $id RETURNING id`,
      { bind: { id }, type: QueryTypes.SELECT }
    );
    return Boolean(article);
  }
}
