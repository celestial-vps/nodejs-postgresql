import Joi from 'joi';

const uuid = Joi.string().uuid({ version: ['uuidv4'] });
const date = Joi.date().iso().raw();
const text = (max) => Joi.string().trim().min(1).max(max);
const paging = {
  page: Joi.number().integer().min(1).max(1000000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20)
};

export const hrisPeopleSchemas = {
  orgUnitCreate: Joi.object({
    code: text(40).uppercase().required(),
    name: text(120).required(),
    parentId: uuid.allow(null),
    managerEmployeeId: uuid.allow(null),
    active: Joi.boolean().default(true)
  }),

  positionCreate: Joi.object({
    code: text(40).uppercase().required(),
    title: text(120).required(),
    grade: text(40).allow(null, ''),
    description: Joi.string().trim().max(1000).allow(null, ''),
    jobLevelId: uuid.allow(null),
    jobFamilyId: uuid.allow(null),
    active: Joi.boolean().default(true)
  }),

  employeeAssignmentCreate: Joi.object({
    employeeId: uuid.required(),
    orgUnitId: uuid.required(),
    positionId: uuid.required(),
    managerEmployeeId: uuid.allow(null),
    matrixManagerEmployeeId: uuid.allow(null),
    effectiveFrom: date.required()
  }),

  leaveBalanceQuery: Joi.object({
    year: Joi.number().integer().min(2000).max(2100).default(new Date().getFullYear())
  }),

  leaveCalendarQuery: Joi.object({
    from: date.required(),
    to: date.required()
  }).custom((value, helpers) => value.from > value.to ? helpers.error('date.range') : value)
    .messages({ 'date.range': '"from" must be on or before "to"' }),

  expenseClaimCreate: Joi.object({
    category: text(80).required(),
    amount: Joi.number().positive().max(100000000000).required(),
    expenseDate: date.required(),
    description: text(1000).required(),
    receiptStorageKey: text(500).allow(null, ''),
    branchCode: text(80).allow(null, ''),
    costCenterCode: text(80).allow(null, ''),
    projectCode: text(80).allow(null, '')
  }),

  expenseClaimList: Joi.object({
    ...paging,
    status: Joi.string().valid('all', 'pending', 'approved', 'rejected', 'paid').default('all')
  }),

  expenseClaimDecision: Joi.object({
    decision: Joi.string().valid('approved', 'rejected', 'paid').required(),
    decisionNote: Joi.string().trim().max(500).allow(null, ''),
    paymentReference: Joi.string().trim().max(160).allow(null, '')
  }),

  kpiTemplateCreate: Joi.object({
    name: text(120).required(),
    department: text(100).allow(null, ''),
    jobTitle: text(120).allow(null, ''),
    metrics: Joi.array().items(Joi.object({
      name: text(120).required(),
      target: Joi.number().min(0).required(),
      weight: Joi.number().positive().max(100).required()
    })).min(1).max(30).required(),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) => {
    const total = value.metrics.reduce((sum, metric) => sum + metric.weight, 0);
    return Math.abs(total - 100) > 0.001 ? helpers.error('number.precision') : value;
  }).messages({ 'number.precision': 'KPI metric weights must total 100' }),

  developmentPlanCreate: Joi.object({
    employeeId: uuid.required(),
    title: text(160).required(),
    objective: text(1000).required(),
    action: text(2000).required(),
    dueDate: date.allow(null),
    managerNote: Joi.string().trim().max(1000).allow(null, '')
  }),

  developmentPlanUpdate: Joi.object({
    status: Joi.string().valid('planned', 'in_progress', 'completed', 'cancelled'),
    managerNote: Joi.string().trim().max(1000).allow(null, '')
  }).min(1),

  developmentPlanList: Joi.object({
    ...paging,
    status: Joi.string().valid('all', 'planned', 'in_progress', 'completed', 'cancelled').default('all')
  }),

  payrollComponentCreate: Joi.object({
    employeeId: uuid.required(),
    name: text(120).required(),
    componentType: Joi.string().valid('earning', 'deduction').required(),
    amount: Joi.number().min(0).max(100000000000).required(),
    taxable: Joi.boolean().default(true),
    includedInBpjsBase: Joi.boolean().default(false),
    effectiveFrom: date.required(),
    effectiveTo: date.allow(null),
    active: Joi.boolean().default(true)
  }).custom((value, helpers) =>
    value.effectiveTo && value.effectiveFrom > value.effectiveTo
      ? helpers.error('date.range')
      : value
  ).messages({ 'date.range': '"effectiveFrom" must be on or before "effectiveTo"' }),

  payrollComponentList: Joi.object({
    ...paging,
    employeeId: uuid
  }),

  payoutAccount: Joi.object({
    bankName: text(120).required(),
    accountHolder: text(160).required(),
    accountNumber: Joi.string().trim().pattern(/^\d{5,34}$/).required()
  }),
  payoutAccountChange: Joi.object({
    bankName: text(120).required(), accountHolder: text(160).required(),
    accountNumber: Joi.string().trim().pattern(/^\d{5,34}$/).required(), reason: Joi.string().trim().min(5).max(500).required()
  }),

  payrollTaxYear: Joi.object({
    year: Joi.number().integer().min(2000).max(2100).default(new Date().getFullYear())
  })
};
