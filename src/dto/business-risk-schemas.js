import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const category = Joi.string().valid('supplier','warehouse','branch','channel','financial','people','technology','compliance','other');
const status = Joi.string().valid('open','mitigating','accepted','resolved');

export const businessRiskSchemas = {
  riskParams: Joi.object({ id: uuid.required() }),
  createRisk: Joi.object({
    branchId: uuid.allow(null), title: Joi.string().trim().min(3).max(180).required(),
    category: category.required(), severity: Joi.number().integer().min(1).max(5).required(),
    likelihood: Joi.number().integer().min(1).max(5).required(), ownerUserId: uuid.allow(null),
    mitigation: Joi.string().trim().min(3).max(5000).required(),
    reviewDueAt: Joi.date().iso().allow(null).default(null), status: status.default('open'),
  }),
  updateRisk: Joi.object({
    branchId: uuid.allow(null), title: Joi.string().trim().min(3).max(180), category,
    severity: Joi.number().integer().min(1).max(5), likelihood: Joi.number().integer().min(1).max(5),
    ownerUserId: uuid.allow(null), mitigation: Joi.string().trim().min(3).max(5000),
    reviewDueAt: Joi.date().iso().allow(null), status,
    reason: Joi.string().trim().max(500).allow('', null),
  }).min(1),
  dependencyQuery: Joi.object({}),
  warehouseImpact: Joi.object({ warehouseId: uuid.required() }),
  branchImpact: Joi.object({ branchId: uuid.required(), reroutePct: Joi.number().min(0).max(100).default(0),
    recipientBranchIds: Joi.array().items(uuid).max(50).default([]) }),
};
