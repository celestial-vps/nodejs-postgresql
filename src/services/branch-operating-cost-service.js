import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { BranchOperatingCostRepository } from '../repositories/branch-operating-cost-repository.js';
import { BranchOperatingCostDataRepository } from '../repositories/branch-operating-cost-data-repository.js';
const dataRepository = new BranchOperatingCostDataRepository();

const categories = new Set([
  'rent',
  'utilities',
  'maintenance',
  'supplies',
  'logistics',
  'marketing',
  'other'
]);

export function createBranchOperatingCostService({
  db,
  expenseModel = BranchOperatingCostDataRepository.models.BranchOperatingExpense,
  branchModel = BranchOperatingCostDataRepository.models.StoreBranch,
  idGenerator = randomUUID
} = {}) {
  const sqlRepository = new BranchOperatingCostRepository(db);
  function assertBranch(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }
  return {
    async create(input, actorId, branchIds = null) {
      if (!categories.has(input.category)) {
        throw new AppError(400, 'INVALID_BRANCH_EXPENSE_CATEGORY', 'Kategori biaya cabang tidak valid');
      }
      const branch = await dataRepository.createStoreBranchFindByPk(branchModel, input);
      if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
      assertBranch(branch.id, branchIds);
      return dataRepository.createBranchOperatingExpenseCreate(expenseModel, idGenerator, input, actorId);
    },

    async list({ page = 1, limit = 20, branchId, category, from, to } = {}, branchIds = null) {
      if (branchId) assertBranch(branchId, branchIds);
      const where = dataRepository.listCondition(branchId, branchIds, category, from, to);
      const result = await dataRepository.listBranchOperatingExpenseFindAndCountAll(expenseModel, where, branchModel, limit, page);
      return {
        data: result.rows.map((row) => row.get({ plain: true })),
        pagination: { page, limit, total: result.count, totalPages: Math.ceil(result.count / limit) }
      };
    },

    async trends({ from, to, branchId } = {}, branchIds = null) {
      if (branchId) assertBranch(branchId, branchIds);
      if (!from || !to || from > to) {
        throw new AppError(400, 'INVALID_EXPENSE_DATE_RANGE', 'Rentang tanggal laporan biaya tidak valid');
      }
      const rows = await sqlRepository.statement({ from, to, branchId: branchId ?? null, branchIds: Array.isArray(branchIds) ? branchIds : null });
      return rows.map((row) => ({
        ...row,
        entryCount: Number(row.entryCount),
        total: Number(row.total)
      }));
    }
  };
}

export const branchOperatingCostService = createBranchOperatingCostService();
