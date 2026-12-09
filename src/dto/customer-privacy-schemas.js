import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });

export const customerPrivacySchemas = {
  createRequest: Joi.object({
    requestType: Joi.string().valid('access', 'erasure').required(),
    reason: Joi.string().trim().max(1000).allow('').default('')
  }),
  list: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  retentionCandidates: Joi.object({
    limit: Joi.number().integer().min(1).max(500).default(100)
  }),
  retentionReview: Joi.object({
    reason: Joi.string().trim().min(5).max(1000).required()
  }),
  export: Joi.object({ requestId: uuid.required() }),
  requestId: Joi.object({ id: uuid.required() }),
  review: Joi.object({
    decision: Joi.string().valid('approve', 'reject').required(),
    note: Joi.string().trim().max(1000).allow('').default('')
  }),
  retentionCategory: Joi.object({
    dataCategory: Joi.string().valid('customer_profiles', 'support_content', 'marketing_preferences').required()
  }),
  retentionPolicy: Joi.object({
    retentionDays: Joi.number().integer().min(1).max(36500).required(),
    legalBasis: Joi.string().trim().min(3).max(500).required(),
    enabled: Joi.boolean().required()
  })
};
