import Joi from 'joi';

const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });

export const businessPlanningSchemas = {
  createScenario: Joi.object({
    name: Joi.string().trim().min(2).max(120).required(),
    branchId: uuid.allow(null),
    baselineMonths: Joi.number().integer().min(1).max(24).default(6),
    projectionMonths: Joi.number().integer().min(1).max(36).default(12),
    fallbackMonthlyRevenue: Joi.number().min(0).max(999999999999).default(0),
    fallbackMarginPct: Joi.number().min(0).max(99.99).default(30),
    monthlyFixedCost: Joi.number().min(0).max(999999999999).required(),
    monthlyHeadOfficeAllocation: Joi.number().min(0).max(999999999999).default(0),
    monthlySalesGrowthPct: Joi.number().min(-100).max(200).default(0),
    optimisticGrowthPct: Joi.number().min(-100).max(300).default(15),
    conservativeGrowthPct: Joi.number().min(-100).max(200).default(-10),
    inflationPct: Joi.number().min(0).max(100).default(0),
    supplierCostInflationPct: Joi.number().min(0).max(100).allow(null).default(null),
    exchangeRateChangePct: Joi.number().min(-100).max(500).default(0),
    importedCostSharePct: Joi.number().min(0).max(100).default(0),
    monthlyLaborCost: Joi.number().min(0).max(999999999999).default(0),
    wageIncreasePct: Joi.number().min(-50).max(200).default(0),
    supplierTransitionCost: Joi.number().min(0).max(999999999999).default(0),
    monthlyLogisticsCost: Joi.number().min(0).max(999999999999).default(0),
    logisticsIncreasePct: Joi.number().min(-50).max(500).default(0),
    pricePassThroughPct: Joi.number().min(0).max(100).default(0),
    openDaysPerMonth: Joi.number().integer().min(1).max(31).default(26),
    currentHoursPerDay: Joi.number().min(1).max(24).default(10),
    plannedHoursPerDay: Joi.number().min(1).max(24).default(10),
    hoursSalesElasticity: Joi.number().min(0).max(2).default(1),
    transactionsPerHourCapacity: Joi.number().min(0).max(10000).default(0),
    warehouseOrdersPerDay: Joi.number().min(0).max(100000).default(0),
    staffCount: Joi.number().integer().min(0).max(10000).default(0),
    transactionsPerStaffPerHour: Joi.number().min(0).max(1000).default(0),
    averageBasket: Joi.number().min(0).max(999999999).default(0),
    targetUtilizationPct: Joi.number().min(0).max(100).default(70),
    startupCapital: Joi.number().min(0).max(999999999999).default(0),
    rentDepositCapital: Joi.number().min(0).max(999999999999).default(0),
    renovationCapital: Joi.number().min(0).max(999999999999).default(0),
    equipmentCapital: Joi.number().min(0).max(999999999999).default(0),
    initialInventoryCapital: Joi.number().min(0).max(999999999999).default(0),
    licensingCapital: Joi.number().min(0).max(999999999999).default(0),
    launchMarketingCapital: Joi.number().min(0).max(999999999999).default(0),
    workingCapitalReserve: Joi.number().min(0).max(999999999999).default(0),
    emergencyFundMonths: Joi.number().min(1).max(12).default(3),
    stressSalesDropPct: Joi.number().min(1).max(100).default(30),
    categoryMixShiftPct: Joi.number().min(0).max(50).default(10),
    reviewDueAt: Joi.date().iso().allow(null).default(null),
    plannedOpeningDate: Joi.date().iso().allow(null).default(null),
    openingBudget: Joi.number().min(0).max(999999999999).default(0),
    minimumMarginPct: Joi.number().min(0).max(99.99).default(15),
    targetMonthlyRevenue: Joi.number().min(0).max(999999999999).default(0)
  }),
  scenarioParams: Joi.object({ id: uuid.required() })
};

businessPlanningSchemas.reviewScenario = Joi.object({
  reviewDueAt: Joi.date().iso().allow(null),
  reviewNote: Joi.string().trim().max(500).allow('', null).default(null)
});

businessPlanningSchemas.openingProgress = Joi.object({
  openingStage: Joi.string().valid('planning','site_selected','permits','renovation','staffing','stocking','open','paused').required(),
  actualOpeningDate: Joi.date().iso().allow(null),
  actualStartupCapital: Joi.number().min(0).max(999999999999).allow(null),
  note: Joi.string().trim().max(500).allow('', null).default(null)
});
