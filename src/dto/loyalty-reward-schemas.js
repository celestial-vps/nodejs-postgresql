import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const updateWindowFields = {
  startsAt: Joi.date().iso(),
  expiresAt: Joi.date().iso().allow(null)
};

export const loyaltyRewardSchemas = {
  list: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  create: Joi.object({
    name: Joi.string().trim().min(1).max(120).required(),
    description: Joi.string().trim().max(1000).allow('', null).optional(),
    pointsCost: Joi.number().integer().min(1).max(2147483647).required(),
    quota: Joi.number().integer().min(1).max(2147483647).required(),
    startsAt: Joi.date().iso().required(),
    expiresAt: Joi.date().iso().allow(null)
  }).custom((value, helpers) => value.expiresAt && value.expiresAt <= value.startsAt
    ? helpers.error('any.invalid')
    : value
  ).messages({ 'any.invalid': 'Reward expiration must be after its start date' }),
  update: Joi.object({
    name: Joi.string().trim().min(1).max(120),
    description: Joi.string().trim().max(1000).allow('', null),
    pointsCost: Joi.number().integer().min(1).max(2147483647),
    quota: Joi.number().integer().min(1).max(2147483647),
    ...updateWindowFields,
    active: Joi.boolean()
  }).min(1).custom((value, helpers) => value.expiresAt && value.startsAt && value.expiresAt <= value.startsAt
    ? helpers.error('any.invalid')
    : value
  ).messages({ 'any.invalid': 'Reward expiration must be after its start date' }),
  redeem: Joi.object({
    idempotencyKey: Joi.string().trim().min(12).max(120).pattern(/^[A-Za-z0-9._:-]+$/).required()
  }),
  redemptionList: Joi.object({
    page: Joi.number().integer().min(1).max(1000000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('pending', 'fulfilled').optional()
  }),
  id: Joi.object({ id: uuid.required() })
};
