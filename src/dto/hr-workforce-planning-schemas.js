import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] });
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
export const hrWorkforcePlanningSchemas = {
  range: Joi.object({ from: date.required(), to: date.required(), branchId: uuid.allow('') }).custom((value, helpers) => value.from <= value.to ? value : helpers.error('date.order')),
  branchQuery: Joi.object({ branchId: uuid.allow('') }),
  assignment: Joi.object({ employeeId: uuid.required(), shiftId: uuid.required(), branchId: uuid.required(), workDate: date.required(), notes: Joi.string().trim().max(500).allow('', null) }),
  recurringRoster: Joi.object({ branchId: uuid.required(), startDate: date.required(), weeks: Joi.number().integer().min(1).max(12).required(), minimumStaffPerShift: Joi.number().integer().min(1).max(500).default(1) }),
  requirement: Joi.object({ branchId: uuid.required(), shiftId: uuid.required(), dayOfWeek: Joi.number().integer().min(0).max(6).required(), requiredCount: Joi.number().integer().min(1).max(500).required() }),
  swapCreate: Joi.object({ requesterAssignmentId: uuid.required(), targetAssignmentId: uuid.required(), reason: Joi.string().trim().min(1).max(500).required() }),
  swapDecision: Joi.object({ decision: Joi.string().valid('approved', 'rejected').required(), decisionNote: Joi.string().trim().max(500).allow('', null) }),
  overtimeBudget: Joi.object({ branchId: uuid.required(), month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required(), hoursBudget: Joi.number().min(0).max(100000).precision(2).required(), amountBudget: Joi.number().min(0).max(999999999999.99).precision(2).required() }),
  overtimeQuery: Joi.object({ month: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])-01$/).required(), branchId: uuid.allow('') })
};
