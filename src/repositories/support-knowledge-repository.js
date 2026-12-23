import { Op, col, fn } from 'sequelize';
import { SupportKnowledgeArticle, User } from '../config/models.js';
import { insertReturning, updateReturning } from './model-rows.js';

const summaryAttributes = ['id', 'title', 'summary', 'category', 'tags', 'status', 'authorId', [col('author.name'), 'authorName'],
  'publishedAt', 'createdAt', 'updatedAt'];
const writtenAttributes = ['id', 'title', 'summary', 'content', 'category', 'tags', 'status', 'authorId', 'publishedAt', 'createdAt', 'updatedAt'];
const withAuthor = { model: User, as: 'author', attributes: [], required: false };

export class SupportKnowledgeRepository {
  async list({ isAdmin, search, category, tag, status, limit, offset }) {
    const where = {};
    if (!isAdmin) where.status = 'published';
    else if (status && status !== 'all') where.status = status;
    if (search) {
      const pattern = { [Op.iLike]: `%${search}%` };
      where[Op.or] = [{ title: pattern }, { summary: pattern }, { content: pattern }];
    }
    if (category) where.category = category;
    if (tag) where.tags = { [Op.contains]: [tag] };
    const [articles, total] = await Promise.all([
      SupportKnowledgeArticle.findAll({
        attributes: summaryAttributes,
        include: [withAuthor],
        where,
        order: [[fn('COALESCE', col('SupportKnowledgeArticle.published_at'), col('SupportKnowledgeArticle.updated_at')), 'DESC'], ['id', 'DESC']],
        limit,
        offset,
        raw: true
      }),
      SupportKnowledgeArticle.count({ where })
    ]);
    return { data: articles, total };
  }

  async findById(id, { includeDraft = false } = {}) {
    return SupportKnowledgeArticle.findOne({
      attributes: [...summaryAttributes.slice(0, 3), 'content', ...summaryAttributes.slice(3)],
      include: [withAuthor],
      where: { id, ...(includeDraft ? {} : { status: 'published' }) },
      raw: true
    });
  }

  listCategories({ isAdmin }) {
    return SupportKnowledgeArticle.findAll({
      attributes: ['category'],
      where: isAdmin ? {} : { status: 'published' },
      group: ['category'],
      order: [['category', 'ASC']],
      raw: true
    }).then((rows) => rows.map((row) => row.category));
  }

  async create({ id, title, summary, content, category, tags, status, authorId }) {
    const [article] = await insertReturning(SupportKnowledgeArticle, {
      id, title, summary, content, category, tags, status, authorId,
      publishedAt: status === 'published' ? fn('now') : null
    }, {}, writtenAttributes);
    return article;
  }

  /** Updates the given fields; publishing keeps the first publication time, unpublishing clears it. */
  async update(id, values) {
    const changes = {};
    for (const field of ['title', 'summary', 'content', 'category', 'tags', 'status']) {
      if (values[field] !== undefined) changes[field] = values[field];
    }
    if (values.status !== undefined) {
      changes.publishedAt = values.status === 'published' ? fn('COALESCE', col('published_at'), fn('now')) : null;
    }
    const [article] = await updateReturning(SupportKnowledgeArticle, changes, { where: { id } }, writtenAttributes);
    return article ?? null;
  }

  async delete(id) {
    return (await SupportKnowledgeArticle.destroy({ where: { id } })) > 0;
  }
}
