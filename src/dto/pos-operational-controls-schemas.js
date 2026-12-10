import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const amount = Joi.number().positive().precision(2).max(999999999999.99);

export const posOperationalControlsSchemas = {
  cashFundCreate: Joi.object({
    branchId: uuid.allow(null),
    code: Joi.string().trim().min(1).max(40).required(),
    name: Joi.string().trim().min(1).max(120).required(),
    fixedFloat: amount.required(),
    custodianId: uuid.allow(null)
  }),
  cashFundTransaction: Joi.object({
    transactionType: Joi.string().valid('expense', 'replenish').required(),
    amount: amount.required(),
    reference: Joi.string().trim().min(1).max(120).required(),
    description: Joi.string().trim().min(1).max(500).required(),
    receiptReference: Joi.string().trim().max(240).allow('', null)
  }),
  cashHandoffCreate: Joi.object({
    branchId: uuid,
    toUserId: uuid,
    safeReference: Joi.string().trim().min(1).max(120),
    amount: amount.required(),
    note: Joi.string().trim().max(500).allow('', null)
  }).xor('toUserId', 'safeReference'),
  cashHandoffDecision: Joi.object({
    status: Joi.string().valid('accepted', 'rejected').required(),
    decisionNote: Joi.string().trim().min(3).max(500).required()
  }),
  bankStatementImport: Joi.object({
    accountLabel: Joi.string().trim().min(1).max(120).required(),
    statementReference: Joi.string().trim().min(1).max(120).required(),
    csv: Joi.string().min(1).max(1048576).required()
  }),
  list: Joi.object({
    limit: Joi.number().integer().min(1).max(200).default(50)
  }),
  handoffList: Joi.object({
    status: Joi.string().valid('pending', 'accepted', 'rejected', 'all').default('pending'),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  pickupSlotCreate: Joi.object({
    warehouseId: uuid.required(),
    startsAt: Joi.date().iso().required(),
    endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
    capacity: Joi.number().integer().min(1).max(10000).required()
  }),
  pickupSlotList: Joi.object({
    warehouseId: uuid.required(),
    from: Joi.date().iso().optional(),
    to: Joi.date().iso().greater(Joi.ref('from')).optional()
  })
};
