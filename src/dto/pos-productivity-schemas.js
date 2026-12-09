import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const branch = uuid.required();
const paging = Joi.object({ limit: Joi.number().integer().min(1).max(200).default(100) });
const date = Joi.date().iso();

export const posProductivitySchemas = {
  targets: Joi.object({
    branchId: branch,
    targetDate: date.required(),
    hours: Joi.array().items(Joi.object({
      hourOfDay: Joi.number().integer().min(0).max(23).required(),
      targetAmount: Joi.number().min(0).precision(2).max(999999999999.99).required()
    }).required()).min(1).max(24).unique('hourOfDay').required()
  }),
  targetList: Joi.object({ branchId: uuid, from: date, to: date.min(Joi.ref('from')) }),
  commissionRule: Joi.object({
    name: Joi.string().trim().min(1).max(120).required(),
    branchId: uuid.allow(null),
    ratePercent: Joi.number().min(0).max(100).precision(4).required(),
    effectiveFrom: date.required(),
    effectiveTo: date.min(Joi.ref('effectiveFrom')).allow(null),
    active: Joi.boolean().default(true)
  }),
  commissionCalculate: Joi.object({
    saleId: uuid.required(),
    allocations: Joi.array().items(Joi.object({
      userId: uuid.required(),
      sharePercent: Joi.number().greater(0).max(100).precision(4).required()
    }).required()).min(1).max(20).unique('userId').required()
  }),
  logbookCreate: Joi.object({
    branchId: branch,
    registerId: uuid.allow(null),
    entryType: Joi.string().trim().min(1).max(40).required(),
    severity: Joi.string().valid('normal', 'attention', 'urgent').default('normal'),
    note: Joi.string().trim().min(1).max(2000).required(),
    reference: Joi.string().trim().max(160).allow('', null)
  }),
  reviewTaskCreate: Joi.object({
    branchId: branch,
    taskType: Joi.string().trim().min(1).max(40).required(),
    title: Joi.string().trim().min(1).max(160).required(),
    details: Joi.string().max(5000).allow('', null),
    subjectUserId: uuid.allow(null),
    assignedTo: uuid.allow(null),
    dueAt: Joi.date().iso().allow(null)
  }),
  decision: Joi.object({
    status: Joi.string().valid('in_review', 'completed', 'dismissed').required(),
    decisionNote: Joi.string().trim().min(2).max(1000).required()
  }),
  coachingCreate: Joi.object({
    branchId: branch,
    cashierId: uuid.required(),
    subject: Joi.string().trim().min(1).max(160).required(),
    privateNote: Joi.string().trim().min(1).max(5000).required(),
    followUpAt: Joi.date().iso().allow(null)
  }),
  procedureTemplate: Joi.object({
    branchId: uuid.allow(null),
    code: Joi.string().trim().min(1).max(40).required(),
    title: Joi.string().trim().min(1).max(160).required(),
    category: Joi.string().trim().min(1).max(40).required(),
    steps: Joi.array().items(Joi.string().trim().min(1).max(1000)).min(1).max(100).required(),
    active: Joi.boolean().default(true)
  }),
  checkoutAuditSample: Joi.object({
    branchId: branch,
    from: Joi.date().iso().required(),
    to: Joi.date().iso().greater(Joi.ref('from')).required(),
    samplingRate: Joi.number().min(0.0001).max(1).precision(4).required(),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  checkoutAuditReview: Joi.object({
    status: Joi.string().valid('passed', 'failed', 'waived').required(),
    checklist: Joi.array().items(Joi.object({
      item: Joi.string().trim().min(1).max(160).required(),
      passed: Joi.boolean().required(),
      note: Joi.string().trim().max(500).allow('', null)
    })).min(1).max(100).required(),
    findings: Joi.when('status', {
      is: Joi.valid('failed', 'waived'),
      then: Joi.string().trim().min(1).max(2000).required(),
      otherwise: Joi.string().trim().max(2000).allow('', null)
    })
  }),
  reviewSchedule: Joi.object({
    branchId: branch,
    cashierId: uuid.required(),
    reviewerId: uuid.required(),
    reviewDate: date.required(),
    reviewType: Joi.string().trim().min(1).max(40).default('routine'),
    notes: Joi.string().trim().max(1000).allow('', null),
    status: Joi.string().valid('scheduled', 'completed', 'cancelled').default('scheduled')
  }),
  trainingGate: Joi.object({
    permissionKey: Joi.string().trim().pattern(/^[a-z][a-z0-9._-]{2,119}$/).required(),
    trainingKey: Joi.string().trim().pattern(/^[a-z][a-z0-9._-]{2,79}$/).required(),
    title: Joi.string().trim().min(1).max(160).required(),
    active: Joi.boolean().default(true)
  }),
  trainingCompletion: Joi.object({
    userId: uuid.required(),
    trainingKey: Joi.string().trim().pattern(/^[a-z][a-z0-9._-]{2,79}$/).required(),
    expiresAt: Joi.date().iso().allow(null),
    note: Joi.string().trim().max(500).allow('', null)
  }),
  shiftChecklistTemplate: Joi.object({
    branchId: uuid.allow(null),
    phase: Joi.string().valid('opening', 'closing').required(),
    code: Joi.string().trim().lowercase().pattern(/^[a-z0-9][a-z0-9._-]{0,39}$/).required(),
    title: Joi.string().trim().min(1).max(160).required(),
    items: Joi.array().items(Joi.object({
      key: Joi.string().trim().lowercase().pattern(/^[a-z0-9][a-z0-9._-]{0,79}$/).required(),
      label: Joi.string().trim().min(1).max(240).required(),
      required: Joi.boolean().default(true)
    })).min(1).max(100).unique('key').required(),
    active: Joi.boolean().default(true)
  }),
  shiftChecklistTemplateList: Joi.object({
    branchId: uuid.allow(null),
    phase: Joi.string().valid('opening', 'closing').allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  shiftChecklistCompletion: Joi.object({
    templateId: uuid.required(),
    items: Joi.array().items(Joi.object({
      itemKey: Joi.string().trim().lowercase().pattern(/^[a-z0-9][a-z0-9._-]{0,79}$/).required(),
      completed: Joi.boolean().required(),
      note: Joi.string().trim().max(1000).allow('', null)
    })).min(1).max(100).unique('itemKey').required()
  }),
  shiftChecklistComplianceList: Joi.object({
    branchId: uuid.allow(null),
    phase: Joi.string().valid('opening', 'closing').allow(null),
    from: Joi.date().iso().required(),
    to: Joi.date().iso().greater(Joi.ref('from')).required()
  }),
  branchList: Joi.object({
    branchId: uuid.allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  reviewTaskList: Joi.object({
    branchId: uuid.allow(null),
    status: Joi.string().valid('open', 'in_review', 'completed', 'dismissed').allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  dateList: Joi.object({
    branchId: uuid.allow(null),
    userId: uuid.allow(null),
    from: date,
    to: date.min(Joi.ref('from')),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  auditList: Joi.object({
    branchId: uuid.allow(null),
    status: Joi.string().valid('pending', 'passed', 'failed', 'waived').allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  coachingList: Joi.object({
    cashierId: uuid.allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  trainingList: Joi.object({
    userId: uuid.allow(null),
    limit: Joi.number().integer().min(1).max(200).default(100)
  }),
  permissionKey: Joi.object({
    permissionKey: Joi.string().pattern(/^[a-z][a-z0-9._-]{2,119}$/).required()
  }),
  list: paging
};
