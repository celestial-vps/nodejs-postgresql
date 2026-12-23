import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { BusinessRiskRepository } from '../repositories/business-risk-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createBusinessRiskService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new BusinessRiskRepository(db);

  async function requireRisk(id, branchIds, transaction) {
    const [risk] = await sqlRepository.requireRisk({ id, branchIds }, transaction);
    if (!risk) throw new AppError(404, 'BUSINESS_RISK_NOT_FOUND', 'Risiko tidak ditemukan');
    return risk;
  }

  async function recordEvent(risk, action, actorId, reason, transaction) {
    await sqlRepository.recordEvent({ id: randomUUID(), riskId: risk.id, action, reason: reason || null,
        snapshot: JSON.stringify(risk), actorId }, transaction);
  }

  return {
    async listRisks(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return sqlRepository.listRisks({ branchIds });
    },

    async createRisk(input, actorId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Tidak ada akses cabang');
      if (input.branchId && Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === input.branchId.toLowerCase())) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      const id = randomUUID();
      return transactionManager.run(async (transaction) => {
        const [risk] = await sqlRepository.createRisk({ id, ...input, branchId: input.branchId ?? null, ownerUserId: input.ownerUserId ?? null,
            reviewDueAt: input.reviewDueAt ?? null, actorId }, transaction);
        await recordEvent(risk, 'created', actorId, null, transaction);
        return risk;
      });
    },

    async updateRisk(id, input, actorId, branchIds = null) {
      if (input.branchId && Array.isArray(branchIds) && !branchIds.some((branchId) => String(branchId).toLowerCase() === input.branchId.toLowerCase())) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      return transactionManager.run(async (transaction) => {
        const before = await requireRisk(id, branchIds, transaction);
        const fields = ['branchId','title','category','severity','likelihood','ownerUserId','mitigation','reviewDueAt','status'];
        const changes = Object.fromEntries(fields.filter((field) => Object.hasOwn(input, field)).map((field) => [field, input[field] ?? null]));
        const [risk] = await sqlRepository.updateRisk({ id, actorId, changes }, transaction);
        await recordEvent(risk, 'updated', actorId, input.reason || 'Perubahan risiko dicatat', transaction);
        return { ...risk, previous: { severity: before.severity, likelihood: before.likelihood, status: before.status } };
      });
    },

    async riskHistory(id, branchIds = null) {
      await requireRisk(id, branchIds);
      return sqlRepository.riskHistory({ id });
    },

    async dependencyMap(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { branches: [], warehouses: [], suppliers: [], channels: [] };
      const filters = { branchIds };
      const [branches, warehouses, suppliers, channels] = await Promise.all([
        sqlRepository.dependencyMapStoreBranches(filters),
        sqlRepository.dependencyMapInventoryWarehouses(filters),
        sqlRepository.dependencyMapVendors(filters),
        sqlRepository.dependencyMapSales(filters)
      ]);
      return { generatedAt: new Date().toISOString(), branches, warehouses, suppliers, channels };
    },

    async simulateWarehouseClosure(warehouseId, branchIds = null) {
      const [warehouse] = await sqlRepository.simulateWarehouseClosureInventoryWarehouses({ warehouseId, branchIds });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
      const items = await sqlRepository.simulateWarehouseClosureInventoryBalances({ warehouseId, branchIds });
      return { warehouse, affectedSkuCount: Number(items[0]?.totalAffectedSkus ?? 0),
        affectedStockValue: Number(items[0]?.totalAffectedStockValue ?? 0),
        potentiallyUncoveredSkuCount: Number(items[0]?.totalUncoveredSkus ?? 0), items };
    },

    async simulateBranchClosure(branchId, { reroutePct = 0, recipientBranchIds = [] } = {}, branchIds = null) {
      const [branch] = await sqlRepository.simulateBranchClosureStoreBranches({ branchId, branchIds });
      if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      if (recipientBranchIds.some((id) => Array.isArray(branchIds) && !branchIds.some((allowed) => String(allowed).toLowerCase()===String(id).toLowerCase()))) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Cabang penerima di luar cakupan akses');
      }
      const [impact] = await sqlRepository.simulateBranchClosureSales({ branchId });
      const [stock] = await sqlRepository.simulateBranchClosureInventoryBalances({ branchId });
      const recipients = recipientBranchIds.length ? await sqlRepository.simulateBranchClosureStoreBranches2({ recipientBranchIds, branchId }) : [];
      const revenue90d = Number(impact.revenue90d);
      const reroutedRevenue90d = revenue90d*reroutePct/100;
      return { branch, periodDays: 90, revenue90d, projectedRevenueAtRisk90d: revenue90d-reroutedRevenue90d,
        projectedRevenueRetained90d: reroutedRevenue90d, costOfGoods90d: Number(impact.costOfGoods90d),
        transactions90d: Number(impact.transactions90d), stockValue: Number(stock.stockValue), reroutePct, recipientBranches: recipients };
    }
  };
}

export const businessRiskService = createBusinessRiskService();
