import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { BusinessPlanningRepository } from '../repositories/business-planning-repository.js';

const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const monthStart = (date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
const addMonths = (date, count) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1));
const asObject = (value) => typeof value === 'string' ? JSON.parse(value) : value;

export function createBusinessPlanningService({ db } = {}) {
  const sqlRepository = new BusinessPlanningRepository(db);

  async function getScenario(id, branchIds) {
    const [row] = await sqlRepository.getScenario({ id, branchIds: branchIds });
    if (!row) throw new AppError(404, 'BUSINESS_SCENARIO_NOT_FOUND', 'Skenario perencanaan tidak ditemukan');
    return row;
  }

  return {
    async list({ branchIds = null, limit = 50 } = {}) {
      if (Array.isArray(branchIds) && branchIds.length === 0) return [];
      const rows = await sqlRepository.list({ branchIds: branchIds, limit });
      return rows.map((row) => ({ ...row, assumptions: asObject(row.assumptions), baseline: asObject(row.baseline),
        projections: asObject(row.projections), snapshot: asObject(row.snapshot), riskSummary: asObject(row.riskSummary) }));
    },

    async create(input, { actorId, branchIds = null } = {}) {
      if (Array.isArray(branchIds) && !branchIds.length) throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Tidak ada akses cabang');
      const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
      if (Array.isArray(branchIds) && !branchId) throw new AppError(400, 'BUSINESS_SCENARIO_BRANCH_REQUIRED', 'Pilih satu cabang untuk membuat skenario');
      if (branchId && Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === branchId.toLowerCase())) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      const periodStartDate = addMonths(new Date(), 1);
      const periodStart = monthStart(periodStartDate);
      const baselineRows = await sqlRepository.createSales({ baselineMonths: input.baselineMonths, branchId, branchIds });
      const baselineRevenue = baselineRows.length
        ? baselineRows.reduce((sum, row) => sum + Number(row.revenue), 0) / input.baselineMonths
        : Number(input.fallbackMonthlyRevenue);
      const baselineCost = baselineRows.length
        ? baselineRows.reduce((sum, row) => sum + Number(row.cost_of_goods), 0) / input.baselineMonths
        : baselineRevenue * (1 - Number(input.fallbackMarginPct) / 100);
      const baselineMarginPct = baselineRevenue > 0 ? Math.max(0, (baselineRevenue - baselineCost) / baselineRevenue * 100) : 0;
      const hoursFactor = Math.pow(input.plannedHoursPerDay / input.currentHoursPerDay, input.hoursSalesElasticity);
      const capitalComponents = ['rentDepositCapital','renovationCapital','equipmentCapital','initialInventoryCapital',
        'licensingCapital','launchMarketingCapital','workingCapitalReserve'];
      const componentCapital = capitalComponents.reduce((sum, key) => sum + Number(input[key] ?? 0), 0);
      const startupCapital = componentCapital > 0 ? componentCapital : Number(input.startupCapital);
      const fixedCostPerMonth = Number(input.monthlyFixedCost) + Number(input.monthlyHeadOfficeAllocation);
      const recurringCostPerMonth = fixedCostPerMonth + Number(input.monthlyLaborCost) + Number(input.monthlyLogisticsCost);
      const supplierInflationPct = !input.supplierCostInflationPct
        ? input.inflationPct : input.supplierCostInflationPct;
      const baseline = {
        fromMonths: input.baselineMonths,
        monthlyRevenue: roundMoney(baselineRevenue),
        monthlyCostOfGoods: roundMoney(baselineCost),
        grossMarginPct: roundMoney(baselineMarginPct),
        averageTransactions: Math.round(baselineRows.reduce((sum, row) => sum + Number(row.transactions), 0) / input.baselineMonths),
        observedMonths: baselineRows.length
      };
      const scenarioRates = [
        { key: 'optimistic', label: 'Optimistis', growthPct: input.optimisticGrowthPct },
        { key: 'normal', label: 'Normal', growthPct: input.monthlySalesGrowthPct },
        { key: 'conservative', label: 'Konservatif', growthPct: input.conservativeGrowthPct },
        { key: 'sales_shock', label: `Penurunan mendadak ${input.stressSalesDropPct}%`, growthPct: input.conservativeGrowthPct, initialDropPct: input.stressSalesDropPct }
      ];
      const projections = scenarioRates.map((scenario) => {
        let cumulativeProfit = -startupCapital;
        let paybackMonth = null;
        const months = Array.from({ length: input.projectionMonths }, (_unused, index) => {
          const month = monthStart(addMonths(periodStartDate, index));
          const shockFactor = index === 0 && scenario.initialDropPct ? 1 - scenario.initialDropPct / 100 : 1;
          const volumeFactor = Math.pow(Math.max(0, 1 + scenario.growthPct / 100), index + 1) * hoursFactor * shockFactor;
          const inflationFactor = Math.pow(1 + input.inflationPct / 100, index + 1);
          const supplierInflationFactor = Math.pow(1 + supplierInflationPct / 100, index + 1);
          const revenue = baselineRevenue * volumeFactor * (1 + input.inflationPct / 100 * input.pricePassThroughPct / 100);
          const fxCost = baselineCost * volumeFactor * input.importedCostSharePct / 100 * input.exchangeRateChangePct / 100;
          const costOfGoods = baselineCost * volumeFactor * supplierInflationFactor + fxCost;
          const allocatedOperatingCost = fixedCostPerMonth * inflationFactor;
          const laborCost = Number(input.monthlyLaborCost) * Math.pow(1 + input.wageIncreasePct / 100, index + 1);
          const logisticsCost = Number(input.monthlyLogisticsCost) * Math.pow(1 + input.logisticsIncreasePct / 100, index + 1);
          const transitionCost = index === 0 ? Number(input.supplierTransitionCost) : 0;
          const operatingCost = allocatedOperatingCost + laborCost + logisticsCost + transitionCost;
          const profit = revenue - costOfGoods - operatingCost;
          cumulativeProfit += profit;
          if (paybackMonth === null && cumulativeProfit >= 0) paybackMonth = index + 1;
          return { month, revenue: roundMoney(revenue), costOfGoods: roundMoney(costOfGoods), operatingCost: roundMoney(operatingCost),
            fxCost: roundMoney(fxCost), laborCost: roundMoney(laborCost), logisticsCost: roundMoney(logisticsCost),
            supplierTransitionCost: roundMoney(transitionCost), profit: roundMoney(profit), cumulativeProfit: roundMoney(cumulativeProfit) };
        });
        return { key: scenario.key, label: scenario.label, monthlyGrowthPct: scenario.growthPct, paybackMonth, months };
      });
      const staffCapacityPerHour = input.staffCount * input.transactionsPerStaffPerHour;
      const throughputPerHour = input.transactionsPerHourCapacity > 0 && staffCapacityPerHour > 0
        ? Math.min(input.transactionsPerHourCapacity, staffCapacityPerHour)
        : Math.max(input.transactionsPerHourCapacity, staffCapacityPerHour);
      const throughputCapacity = throughputPerHour * input.plannedHoursPerDay * input.openDaysPerMonth * input.averageBasket;
      const warehouseCapacity = input.warehouseOrdersPerDay * input.openDaysPerMonth * input.averageBasket;
      const capacityOptions = [throughputCapacity, warehouseCapacity].filter((value) => value > 0);
      const capacityMonthlyRevenue = capacityOptions.length ? Math.min(...capacityOptions) : 0;
      const targetRevenue = Number(input.targetMonthlyRevenue) || capacityMonthlyRevenue * input.targetUtilizationPct / 100;
      const [productRows, lowMarginRows, categoryRows] = await Promise.all([
        sqlRepository.createSaleItems({ baselineMonths: input.baselineMonths, branchId, branchIds }),
        sqlRepository.createProducts({ minimumMarginPct: input.minimumMarginPct }),
        sqlRepository.createSaleItems2({ baselineMonths: input.baselineMonths, branchId, branchIds })
      ]);
      const productRevenue = productRows.reduce((sum, row) => sum + Number(row.revenue), 0);
      const leadingProductSharePct = baselineRevenue > 0 ? Number(productRows[0]?.revenue ?? 0) / (baselineRevenue * input.baselineMonths) * 100 : 0;
      const historicalMonthlyRevenue = baselineRows.map((row) => Number(row.revenue));
      const historicalMeanRevenue = historicalMonthlyRevenue.length
        ? historicalMonthlyRevenue.reduce((sum, value) => sum + value, 0) / historicalMonthlyRevenue.length : baselineRevenue;
      const revenueVariance = historicalMonthlyRevenue.length > 1
        ? historicalMonthlyRevenue.reduce((sum, value) => sum + (value - historicalMeanRevenue) ** 2, 0) / (historicalMonthlyRevenue.length - 1) : 0;
      const emergencyFundEstimate = recurringCostPerMonth * input.emergencyFundMonths
        + Math.sqrt(revenueVariance) * Math.sqrt(input.emergencyFundMonths);
      const categoryMetrics = categoryRows.map((row) => {
        const revenue = Number(row.revenue);
        const costOfGoods = Number(row.cost_of_goods);
        return { branchName: row.branchName, category: row.category,
          revenue: roundMoney(revenue / input.baselineMonths), costOfGoods: roundMoney(costOfGoods / input.baselineMonths),
          marginPct: revenue > 0 ? roundMoney((revenue - costOfGoods) / revenue * 100) : 0,
          mixPct: productRevenue > 0 ? Number(row.revenue) / productRevenue * 100 : 0 };
      });
      const highestMarginCategory = [...categoryMetrics].sort((a, b) => b.marginPct - a.marginPct)[0];
      const lowestMarginCategory = [...categoryMetrics].sort((a, b) => a.marginPct - b.marginPct)[0];
      const mixShift = highestMarginCategory && lowestMarginCategory && highestMarginCategory !== lowestMarginCategory
        ? Math.min(input.categoryMixShiftPct, lowestMarginCategory.mixPct) / 100 : 0;
      const currentWeightedMargin = categoryMetrics.reduce((sum, item) => sum + item.mixPct / 100 * item.marginPct, 0);
      const optimizedMixMargin = currentWeightedMargin + (highestMarginCategory && lowestMarginCategory
        ? mixShift * (highestMarginCategory.marginPct - lowestMarginCategory.marginPct) : 0);
      const categoryBreakEven = categoryMetrics.map((item) => {
        const share = categoryMetrics.reduce((sum, row) => sum + row.revenue, 0) > 0
          ? item.revenue / categoryMetrics.reduce((sum, row) => sum + row.revenue, 0) : 0;
        const contributionMargin = item.revenue > 0 ? 1 - item.costOfGoods / item.revenue : 0;
        const allocatedFixedCost = fixedCostPerMonth * share;
        return { branchName: item.branchName, category: item.category, monthlyRevenue: item.revenue,
          marginPct: item.marginPct, allocatedFixedCost: roundMoney(allocatedFixedCost),
          breakEvenRevenue: contributionMargin > 0 ? roundMoney(allocatedFixedCost / contributionMargin) : null };
      });
      const riskSummary = [];
      if (baselineRows.length === 0) riskSummary.push({ level: 'warning', code: 'NO_HISTORICAL_BASELINE', message: 'Tidak ada penjualan selesai pada periode dasar; proyeksi memakai nilai fallback.' });
      if (baselineRows.length >= 2 && Number(baselineRows.at(-1).revenue) < Number(baselineRows[0].revenue) * 0.9) {
        riskSummary.push({ level: 'warning', code: 'DECLINING_SALES_TREND', message: 'Penjualan bulan terakhir turun lebih dari 10% dibanding bulan pertama pada periode dasar.' });
      }
      if (leadingProductSharePct >= 50) riskSummary.push({ level: 'high', code: 'PRODUCT_CONCENTRATION', message: `Produk teratas menyumbang sekitar ${roundMoney(leadingProductSharePct)}% dari penjualan produk yang tercatat.` });
      if (baselineMarginPct < input.minimumMarginPct) riskSummary.push({ level: 'high', code: 'BASELINE_MARGIN_LOW', message: `Margin dasar ${roundMoney(baselineMarginPct)}% berada di bawah batas ${input.minimumMarginPct}%.` });
      if (targetRevenue > capacityMonthlyRevenue && capacityMonthlyRevenue > 0) riskSummary.push({ level: 'warning', code: 'TARGET_ABOVE_CAPACITY', message: 'Target penjualan bulanan melebihi kapasitas transaksi yang dimasukkan.' });
      if (projections.some((scenario) => scenario.months.some((month) => month.profit < 0))) riskSummary.push({ level: 'warning', code: 'NEGATIVE_PROJECTED_PROFIT', message: 'Setidaknya satu skenario memproyeksikan laba bulanan negatif.' });
      if (Number(input.workingCapitalReserve) < emergencyFundEstimate) riskSummary.push({ level: 'warning', code: 'EMERGENCY_FUND_GAP', message: `Cadangan modal kerja di bawah estimasi dana darurat ${roundMoney(emergencyFundEstimate)}.` });
      if (input.reviewDueAt && new Date(input.reviewDueAt) < new Date()) riskSummary.push({ level: 'warning', code: 'ASSUMPTIONS_REVIEW_OVERDUE', message: 'Asumsi skenario sudah melewati tanggal peninjauan.' });
      if (input.plannedOpeningDate && new Date(input.plannedOpeningDate) < new Date()) riskSummary.push({ level: 'warning', code: 'OPENING_DATE_PASSED', message: 'Tanggal rencana pembukaan cabang telah lewat; perbarui progres pembukaan.' });
      const assumptions = { ...input, branchId };
      const snapshot = {
        capacityMonthlyRevenue: roundMoney(capacityMonthlyRevenue),
        targetMonthlyRevenue: roundMoney(targetRevenue),
        targetCapacityUtilizationPct: capacityMonthlyRevenue > 0 ? roundMoney(targetRevenue / capacityMonthlyRevenue * 100) : 0,
        warehouseMonthlyCapacityRevenue: roundMoney(warehouseCapacity),
        staffMonthlyCapacityRevenue: roundMoney(staffCapacityPerHour * input.plannedHoursPerDay * input.openDaysPerMonth * input.averageBasket),
        emergencyFundEstimate: roundMoney(emergencyFundEstimate),
        salesVolatilityMonthlyStdDev: roundMoney(Math.sqrt(revenueVariance)),
        currentWeightedCategoryMarginPct: roundMoney(currentWeightedMargin),
        optimizedProductMixMarginPct: roundMoney(optimizedMixMargin),
        productMixMarginLiftPct: roundMoney(optimizedMixMargin - currentWeightedMargin),
        categoryBreakEven,
        openingPlan: { plannedDate: input.plannedOpeningDate, openingBudget: input.openingBudget, stage: 'planning' },
        estimatedBranchStartupCapital: roundMoney(startupCapital),
        startupCapitalBreakdown: Object.fromEntries(capitalComponents.map((key) => [key, Number(input[key] ?? 0)])),
        hoursChangeRevenueFactor: roundMoney(hoursFactor),
        productRevenueConcentration: productRows.map((row) => ({ ...row, sharePct: productRevenue ? roundMoney(Number(row.revenue) / productRevenue * 100) : 0 })),
        lowMarginProducts: lowMarginRows.map((row) => ({ ...row, marginPct: Number(row.marginPct) })),
        baselineTrend: baselineRows.map((row) => ({ month: row.month, revenue: Number(row.revenue), costOfGoods: Number(row.cost_of_goods) }))
      };
      const id = randomUUID();
      await sqlRepository.createInsertBusinessPlanningScenarios({ id, branchId, name: input.name, baselineMonths: input.baselineMonths,
          projectionMonths: input.projectionMonths, periodStart, assumptions: JSON.stringify(assumptions),
          baseline: JSON.stringify(baseline), projections: JSON.stringify(projections), snapshot: JSON.stringify(snapshot),
          riskSummary: JSON.stringify(riskSummary), reviewDueAt: input.reviewDueAt ?? null,
          plannedOpeningDate: input.plannedOpeningDate ?? null, actorId });
      return { id, name: input.name, branchId, periodStart, assumptions, baseline, projections, snapshot, riskSummary,
        reviewDueAt: input.reviewDueAt ?? null, lastReviewedAt: null, reviewNote: null,
        plannedOpeningDate: input.plannedOpeningDate ?? null, actualOpeningDate: null, openingStage: 'planning',
        actualStartupCapital: null, createdAt: new Date().toISOString() };
    },

    async review(id, input, actorId, branchIds = null) {
      await getScenario(id, branchIds);
      const [row] = await sqlRepository.review({ id, hasReviewDueAt: Object.hasOwn(input,'reviewDueAt'), reviewDueAt: input.reviewDueAt ?? null,
          hasReviewNote: Object.hasOwn(input,'reviewNote'), reviewNote: input.reviewNote || null, actorId });
      return row;
    },

    async updateOpeningProgress(id, input, branchIds = null) {
      const scenario = await getScenario(id, branchIds);
      const [row] = await sqlRepository.updateOpeningProgress({ id, openingStage: input.openingStage,
          hasActualOpeningDate: Object.hasOwn(input,'actualOpeningDate'), actualOpeningDate: input.actualOpeningDate ?? null,
          hasActualStartupCapital: Object.hasOwn(input,'actualStartupCapital'), actualStartupCapital: input.actualStartupCapital ?? null,
          note: input.note || null });
      const plannedDate = scenario.assumptions?.plannedOpeningDate;
      return { ...row,
        openingDateVarianceDays: row.actualOpeningDate && plannedDate
          ? Math.round((new Date(row.actualOpeningDate) - new Date(plannedDate)) / 86400000) : null,
        openingBudgetVariance: row.actualStartupCapital === null || row.openingBudget === null
          ? null : Number(row.actualStartupCapital) - Number(row.openingBudget) };
    },

    async compareActuals(id, branchIds = null) {
      const scenario = await getScenario(id, branchIds);
      const projections = asObject(scenario.projections);
      const periods = [...new Set(projections.flatMap((item) => item.months.map((month) => month.month)))];
      if (!periods.length) return { scenarioId: id, months: [] };
      const rows = await sqlRepository.compareActuals({ periods, branchId: scenario.branch_id });
      const actualByMonth = new Map(rows.map((row) => [String(row.month), row]));
      const normal = projections.find((item) => item.key === 'normal');
      return { scenarioId: id, months: normal.months.map((projection) => {
        const actual = actualByMonth.get(projection.month);
        return { month: projection.month, projectedRevenue: projection.revenue, projectedProfit: projection.profit,
          actualRevenue: actual ? Number(actual.revenue) : null,
          actualCostOfGoods: actual ? Number(actual.cost_of_goods) : null,
          revenueVariance: actual ? roundMoney(Number(actual.revenue) - projection.revenue) : null };
      }) };
    }
  };
}

export const businessPlanningService = createBusinessPlanningService();
