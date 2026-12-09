import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const branchId = { branchId: uuid.required() };
const branchProduct = { ...branchId, productId: uuid.required() };
const placement = Joi.object({
  productId: uuid.required(),
  shelf: Joi.string().trim().min(1).max(80).required(),
  position: Joi.string().trim().min(1).max(80).required(),
  facings: Joi.number().integer().min(1).max(500).default(1)
}).unknown(false);
const inspectionItem = Joi.object({
  label: Joi.string().trim().min(1).max(160).required(),
  passed: Joi.boolean().required(),
  note: Joi.string().trim().max(300).allow('', null)
}).unknown(false);

export const posMerchandisingSchemas = {
  branchParams: Joi.object(branchId),
  branchProductParams: Joi.object(branchProduct),
  productHistoryParams: Joi.object(branchProduct),
  layoutParams: Joi.object({ id: uuid.required() }),
  substituteParams: Joi.object({ id: uuid.required() }),
  productListQuery: Joi.object({
    search: Joi.string().trim().max(100).default('')
  }),
  branchQuery: Joi.object({ branchId: uuid.required() }),
  substituteQuery: Joi.object({
    branchId: uuid.required(),
    productId: uuid.optional()
  }),
  productStatus: Joi.object({
    status: Joi.string().valid('sellable', 'hold', 'clearance', 'discontinued').required(),
    markdownPrice: Joi.number().precision(2).positive().when('status', {
      is: 'clearance', then: Joi.required(), otherwise: Joi.forbidden()
    }),
    reason: Joi.string().trim().min(3).max(500).required()
  }).unknown(false),
  qualityHoldCreate: Joi.object({
    branchId: uuid.required(),
    productId: uuid.required(),
    warehouseId: uuid.allow(null),
    itemCondition: Joi.string().valid('damage', 'sample', 'display').required(),
    quantity: Joi.number().positive().precision(3).max(999999999).required(),
    reason: Joi.string().trim().min(3).max(500).required(),
    expiresAt: Joi.date().iso().greater('now').allow(null)
  }).unknown(false),
  qualityHoldDecision: Joi.object({
    status: Joi.string().valid('approved', 'rejected', 'cleared').required(),
    decisionNote: Joi.string().trim().min(3).max(500).required()
  }).unknown(false),
  displayStock: Joi.object({
    branchId: uuid.required(),
    productId: uuid.required(),
    stockType: Joi.string().valid('display', 'demo').default('display'),
    quantity: Joi.number().min(0).precision(3).max(999999999).required(),
    note: Joi.string().trim().max(500).allow('', null)
  }).unknown(false),
  markdownPolicy: Joi.object({
    branchId: uuid.required(),
    maxMarkdownPercent: Joi.number().min(0).max(100).precision(2).required(),
    minimumMarginPercent: Joi.number().min(0).max(100).precision(2).required(),
    approvalThresholdPercent: Joi.number().min(0).max(100).precision(2).required()
  }).unknown(false),
  substituteCreate: Joi.object({
    branchId: uuid.required(),
    productId: uuid.required(),
    substituteProductId: uuid.required(),
    reason: Joi.string().trim().min(3).max(500).required()
  }).unknown(false),
  shelfLayoutCreate: Joi.object({
    branchId: uuid.required(),
    name: Joi.string().trim().min(1).max(120).required(),
    zone: Joi.string().trim().min(1).max(120).required(),
    placements: Joi.array().items(placement).min(1).max(100).required()
  }).unknown(false),
  shelfInspection: Joi.object({
    checklist: Joi.array().items(inspectionItem).min(1).max(60).required(),
    notes: Joi.string().trim().max(1000).allow('', null)
  }).unknown(false),
  readiness: Joi.object({
    branchId: uuid.required(),
    productId: uuid.required(),
    checklist: Joi.object({
      images: Joi.boolean(),
      barcode: Joi.boolean(),
      pricing: Joi.boolean(),
      shelf: Joi.boolean(),
      training: Joi.boolean(),
      compliance: Joi.boolean(),
      inventory: Joi.boolean()
    }).min(1).required()
  }).unknown(false),
  previewQuery: Joi.object({
    branchId: uuid.required(),
    search: Joi.string().trim().max(100).default('')
  })
};
