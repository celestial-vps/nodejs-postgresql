import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const key = Joi.string().trim().lowercase().pattern(/^[a-z][a-z0-9_.-]{1,99}$/);
export const platformGovernanceSchemas = {
  flagsQuery: Joi.object({ branchId: uuid.allow('') }),
  customFieldsQuery: Joi.object({ entityType: Joi.string().valid('product', 'customer').allow('') }),
  flag: Joi.object({ branchId: uuid.required(), featureKey: key.required(), enabled: Joi.boolean().required(), rolloutPercent: Joi.number().integer().min(0).max(100).default(100), notes: Joi.string().trim().max(500).allow('', null) }),
  flagEvaluation: Joi.object({ branchId: uuid.required(), featureKey: key.required() }),
  field: Joi.object({ entityType: Joi.string().valid('product', 'customer').required(), fieldKey: key.max(80).required(), label: Joi.string().trim().min(1).max(120).required(), fieldType: Joi.string().valid('text', 'number', 'date', 'boolean', 'select').required(), required: Joi.boolean().default(false), options: Joi.when('fieldType', { is: 'select', then: Joi.array().items(Joi.string().trim().min(1).max(120)).min(1).max(100).required(), otherwise: Joi.array().max(0).default([]) }) }),
  values: Joi.object({ values: Joi.object().pattern(key.max(80), Joi.any().allow(null)).max(100).required() }),
  valuesParams: Joi.object({ entityType: Joi.string().valid('product', 'customer').required(), recordId: uuid.required() })
};
