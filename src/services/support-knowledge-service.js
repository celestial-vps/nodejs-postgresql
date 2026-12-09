import { randomUUID } from 'node:crypto';
import { SupportKnowledgeRepository } from '../repositories/support-knowledge-repository.js';
import { AppError } from '../utils/errors.js';

const repository = new SupportKnowledgeRepository();

export function createSupportKnowledgeService(articleRepository = repository) {
  function assertVisible(article, user) {
    if (!article || (article.status !== 'published' && user.role !== 'admin')) {
      throw new AppError(404, 'SUPPORT_ARTICLE_NOT_FOUND', 'Artikel bantuan tidak ditemukan');
    }
    return article;
  }

  function normalizeTags(tags = []) {
    return [...new Set(tags.map((tag) => tag.trim().toLocaleLowerCase()).filter(Boolean))];
  }

  return {
    listArticles(user, query) {
      return articleRepository.list({
        ...query,
        isAdmin: user.role === 'admin',
        search: query.search?.trim() || undefined
      });
    },

    async getArticle(user, id) {
      const article = await articleRepository.findById(id, { includeDraft: user.role === 'admin' });
      return assertVisible(article, user);
    },

    listCategories(user) {
      return articleRepository.listCategories({ isAdmin: user.role === 'admin' });
    },

    createArticle(user, input) {
      return articleRepository.create({
        id: randomUUID(),
        ...input,
        summary: input.summary || '',
        tags: normalizeTags(input.tags),
        status: input.status || 'draft',
        authorId: user.id
      });
    },

    async updateArticle(id, input) {
      const article = await articleRepository.update(id, {
        ...input,
        ...(input.tags === undefined ? {} : { tags: normalizeTags(input.tags) }),
        ...(input.summary === undefined ? {} : { summary: input.summary || '' })
      });
      if (!article) throw new AppError(404, 'SUPPORT_ARTICLE_NOT_FOUND', 'Artikel bantuan tidak ditemukan');
      return article;
    },

    async deleteArticle(id) {
      if (!await articleRepository.delete(id)) {
        throw new AppError(404, 'SUPPORT_ARTICLE_NOT_FOUND', 'Artikel bantuan tidak ditemukan');
      }
    },

    async getLinkableArticle(user, id) {
      const article = await articleRepository.findById(id, { includeDraft: user.role === 'admin' });
      return assertVisible(article, user);
    }
  };
}

const service = createSupportKnowledgeService();
export const listSupportArticles = (...args) => service.listArticles(...args);
export const getSupportArticle = (...args) => service.getArticle(...args);
export const listSupportCategories = (...args) => service.listCategories(...args);
export const createSupportArticle = (...args) => service.createArticle(...args);
export const updateSupportArticle = (...args) => service.updateArticle(...args);
export const deleteSupportArticle = (...args) => service.deleteArticle(...args);
export const getLinkableSupportArticle = (...args) => service.getLinkableArticle(...args);
