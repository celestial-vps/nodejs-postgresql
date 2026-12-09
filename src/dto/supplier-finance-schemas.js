import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const amount = Joi.number().positive().precision(2).max(999999999999.99);
const line = Joi.object({
  invoiceReference: Joi.string().trim().min(1).max(120).required(),
  amount: amount.required()
});

export const supplierFinanceSchemas = {
  preview: Joi.object({
    vendorId: uuid.required(),
    statementReference: Joi.string().trim().min(1).max(120).required(),
    statementDate: Joi.date().iso().required(),
    lines: Joi.array().items(line).min(1).max(500).required()
  }),
  list: Joi.object({ limit: Joi.number().integer().min(1).max(100).default(50) }),
  paymentBatch: Joi.object({
    batchReference: Joi.string().trim().min(1).max(120).required(),
    paymentDate: Joi.date().iso().required(),
    cashAvailable: amount.allow(null),
    items: Joi.array().items(Joi.object({
      openItemId: uuid.required(),
      discountPercent: Joi.number().min(0).max(100).precision(2).default(0),
      discountDeadline: Joi.date().iso().allow(null)
    })).min(1).max(500).required()
  })
};
