import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupportKnowledgeService } from '../src/services/support-knowledge-service.js';
import { supportKnowledgeSchemas } from '../src/dto/support-knowledge-schemas.js';

const admin = { id: 'admin-1', role: 'admin' };
const customer = { id: 'customer-1', role: 'customer' };
const article = { id: 'article-1', status: 'published', title: 'Returns' };

test('customers can search published articles but cannot see drafts', async () => {
  const calls = [];
  const service = createSupportKnowledgeService({
    list: async (input) => { calls.push(input); return { data: [], total: 0 }; },
    findById: async (_id, options) => options.includeDraft ? { id: 'draft-1', status: 'draft' } : null
  });

  await service.listArticles(customer, { search: '  return  ', page: 1, limit: 20, status: 'all' });
  assert.equal(calls[0].isAdmin, false);
  assert.equal(calls[0].search, 'return');
  await assert.rejects(service.getArticle(customer, 'draft-1'), (error) => error.status === 404);
  assert.deepEqual(await service.getArticle(admin, 'draft-1'), { id: 'draft-1', status: 'draft' });
});

test('admin article authoring normalizes tags and assigns the author', async () => {
  let created;
  const service = createSupportKnowledgeService({
    create: async (input) => { created = input; return input; },
    update: async (_id, input) => input
  });
  await service.createArticle(admin, {
    title: 'Returns', content: 'How to return', category: 'Orders', tags: [' Refund ', 'refund', 'ORDER']
  });

  assert.equal(created.authorId, admin.id);
  assert.deepEqual(created.tags, ['refund', 'order']);
  assert.equal(created.status, 'draft');
  assert.deepEqual(await service.updateArticle('article-1', { tags: ['Shipping'] }), { tags: ['shipping'] });
});

test('customers can link only published help articles to tickets', async () => {
  const service = createSupportKnowledgeService({
    findById: async (_id, { includeDraft }) => includeDraft ? { ...article } : { ...article }
  });
  assert.equal((await service.getLinkableArticle(customer, article.id)).id, article.id);

  const draftService = createSupportKnowledgeService({
    findById: async () => ({ id: 'draft-1', status: 'draft' })
  });
  await assert.rejects(
    draftService.getLinkableArticle(customer, 'draft-1'),
    (error) => error.status === 404
  );
});

test('knowledge article schemas validate required authoring fields and search filters', () => {
  assert.equal(supportKnowledgeSchemas.create.validate({
    title: 'Returns policy',
    content: 'Instructions',
    category: 'Orders'
  }).error, undefined);
  assert.ok(supportKnowledgeSchemas.create.validate({ title: 'x', content: '', category: '' }).error);
  assert.ok(supportKnowledgeSchemas.update.validate({}).error);
  assert.equal(supportKnowledgeSchemas.list.validate({ tag: 'Refund' }).value.tag, 'refund');
});
