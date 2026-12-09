import Joi from 'joi';

const tags = Joi.array().items(Joi.string().trim().min(1).max(50)).max(20).unique();

export const supportKnowledgeSchemas = {
  list: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    search: Joi.string().trim().max(120).allow('').default(''),
    category: Joi.string().trim().max(80),
    tag: Joi.string().trim().lowercase().max(50),
    status: Joi.string().valid('all', 'draft', 'published').default('all')
  }),
  create: Joi.object({
    title: Joi.string().trim().min(3).max(180).required(),
    summary: Joi.string().trim().max(500).allow('').default(''),
    content: Joi.string().trim().min(1).max(30000).required(),
    category: Joi.string().trim().min(1).max(80).required(),
    tags: tags.default([]),
    status: Joi.string().valid('draft', 'published').default('draft')
  }),
  update: Joi.object({
    title: Joi.string().trim().min(3).max(180),
    summary: Joi.string().trim().max(500).allow(''),
    content: Joi.string().trim().min(1).max(30000),
    category: Joi.string().trim().min(1).max(80),
    tags,
    status: Joi.string().valid('draft', 'published')
  }).min(1)
};
