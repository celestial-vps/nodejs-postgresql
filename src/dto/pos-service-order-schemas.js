import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const configuration = Joi.object().max(40).unknown(true);
const condition = Joi.object().max(40).unknown(true);
const ticketStatuses = ['open', 'in_progress', 'waiting_customer', 'ready', 'completed', 'cancelled'];
const requireDelayReason = (value, helpers) => {
  if (Object.hasOwn(value, 'scheduledDueAt') && value.scheduledDueAt !== null && !value.delayReason?.trim()) {
    return helpers.error('any.custom');
  }
  return value;
};
const rejectTemplateAndInlineSteps = (value, helpers) => {
  if (value.instructionTemplateId && value.steps?.length) return helpers.error('any.custom');
  return value;
};
const instructionSteps = Joi.array().items(Joi.object({
  componentName: Joi.string().trim().min(1).max(120).required(),
  workDescription: Joi.string().trim().min(1).max(500).required(),
  dueOffsetHours: Joi.number().integer().min(0).max(87600).allow(null)
})).min(1).max(50);

export const posServiceOrderSchemas = {
  ticketCreate: Joi.object({
    branchId: uuid.optional(),
    ticketNumber: Joi.string().trim().min(1).max(40).required(),
    instructionTemplateId: uuid.allow(null),
    customerId: uuid.allow(null),
    productId: uuid.allow(null),
    serialNumber: Joi.string().trim().max(120).allow('', null),
    title: Joi.string().trim().min(1).max(180).required(),
    description: Joi.string().max(5000).allow('', null),
    scheduledDueAt: Joi.date().iso().allow(null),
    estimatedCost: Joi.number().min(0).precision(2).max(999999999999).default(0),
    actualCost: Joi.number().min(0).precision(2).max(999999999999).default(0),
    customerConfiguration: configuration.default({}),
    configurationApprovalRequired: Joi.boolean().default(false),
    steps: Joi.array().items(Joi.object({
      componentName: Joi.string().trim().min(1).max(120).required(),
      workDescription: Joi.string().trim().min(1).max(500).required(),
      scheduledDueAt: Joi.date().iso().allow(null)
    })).max(50).default([])
  }).custom(rejectTemplateAndInlineSteps).messages({
    'any.custom': 'Select an instruction template or provide inline steps, not both'
  }),
  ticketReportQuery: Joi.object({
    view: Joi.string().valid('all', 'open', 'overdue').default('all')
  }),
  instructionTemplateCreate: Joi.object({
    code: Joi.string().trim().min(1).max(40).required(),
    name: Joi.string().trim().min(1).max(160).required(),
    description: Joi.string().max(1000).allow('', null),
    steps: instructionSteps.required()
  }),
  instructionTemplateUpdate: Joi.object({
    code: Joi.string().trim().min(1).max(40),
    name: Joi.string().trim().min(1).max(160),
    description: Joi.string().max(1000).allow('', null),
    active: Joi.boolean(),
    steps: instructionSteps
  }).min(1),
  ticketUpdate: Joi.object({
    status: Joi.string().valid(...ticketStatuses),
    scheduledDueAt: Joi.date().iso().allow(null),
    delayReason: Joi.string().trim().max(500).allow('', null),
    estimatedCost: Joi.number().min(0).precision(2).max(999999999999),
    actualCost: Joi.number().min(0).precision(2).max(999999999999)
  }).min(1).custom(requireDelayReason).messages({
    'any.custom': 'delayReason is required when scheduledDueAt changes'
  }),
  stepCreate: Joi.object({
    componentName: Joi.string().trim().min(1).max(120).required(),
    workDescription: Joi.string().trim().min(1).max(500).required(),
    scheduledDueAt: Joi.date().iso().allow(null)
  }),
  stepUpdate: Joi.object({
    status: Joi.string().valid('pending', 'in_progress', 'blocked', 'completed', 'skipped'),
    scheduledDueAt: Joi.date().iso().allow(null),
    delayReason: Joi.string().trim().max(500).allow('', null),
    assignedTo: uuid.allow(null),
    notes: Joi.string().max(3000).allow('', null)
  }).min(1).custom(requireDelayReason).messages({
    'any.custom': 'delayReason is required when scheduledDueAt changes'
  }),
  configurationDecision: Joi.object({
    decision: Joi.string().valid('approved', 'rejected').required(),
    note: Joi.string().trim().max(1000).allow('', null)
  }),
  rentalCreate: Joi.object({
    customerId: uuid.required(),
    productId: uuid.required(),
    locationId: uuid.required(),
    quantity: Joi.number().positive().precision(3).max(100000).required(),
    depositAmount: Joi.number().min(0).precision(2).max(999999999).required(),
    dueAt: Joi.date().iso().greater('now').required(),
    conditionBefore: condition.required()
  }),
  rentalReturn: Joi.object({
    returnStatus: Joi.string().valid('returned', 'damaged', 'lost').required(),
    conditionAfter: condition.required(),
    returnNote: Joi.string().trim().max(500).allow('', null)
  }),
  layawayCreate: Joi.object({
    customerId: uuid.required(),
    locationId: uuid.required(),
    lines: Joi.array().items(Joi.object({
      productId: uuid.required(),
      quantity: Joi.number().positive().precision(3).max(100000).required(),
      unitPrice: Joi.number().min(0).precision(2).max(999999999).required()
    })).min(1).max(50).required(),
    schedule: Joi.array().items(Joi.object({
      dueOn: Joi.date().iso().required(),
      amount: Joi.number().positive().precision(2).max(999999999).required()
    })).min(1).max(60).required()
  }),
  layawayPayment: Joi.object({
    amount: Joi.number().positive().precision(2).max(999999999).required(),
    paymentMethod: Joi.string().trim().min(1).max(40).required(),
    reference: Joi.string().trim().max(120).allow('', null)
  }),
  layawayStatus: Joi.object({
    status: Joi.string().valid('collected', 'cancelled').required()
  }),
  specialOrderCreate: Joi.object({
    customerId: uuid.allow(null),
    productId: uuid.required(),
    vendorId: uuid.required(),
    quantity: Joi.number().positive().precision(3).max(100000).required(),
    quotedPrice: Joi.number().min(0).precision(2).max(999999999).allow(null),
    expectedAt: Joi.date().iso().allow(null),
    notes: Joi.string().max(1000).allow('', null)
  }),
  specialOrderUpdate: Joi.object({
    status: Joi.string().valid('requested', 'quoted', 'approved', 'ordered', 'received', 'fulfilled', 'cancelled'),
    quotedPrice: Joi.number().min(0).precision(2).max(999999999).allow(null),
    expectedAt: Joi.date().iso().allow(null),
    notes: Joi.string().max(1000).allow('', null)
  }).min(1)
};
