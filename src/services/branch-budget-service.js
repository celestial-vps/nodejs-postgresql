import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { BranchBudgetRepository } from '../repositories/branch-budget-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { BranchBudgetDataRepository } from '../repositories/branch-budget-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new BranchBudgetDataRepository();

const categories = ['rent', 'utilities', 'maintenance', 'supplies', 'logistics', 'marketing', 'other'];
const monthDate = (month) => `${month}-01`;
const isMonth = (month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const plain = (row) => row?.get ? row.get({ plain: true }) : row;

export function createBranchBudgetService({
  db,
  budgetModel = BranchBudgetDataRepository.models.BranchBudget,
  expenseModel = BranchBudgetDataRepository.models.BranchOperatingExpense,
  branchModel = BranchBudgetDataRepository.models.StoreBranch,
  idGenerator = randomUUID
} = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new BranchBudgetRepository(db);
  function assertBranch(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }
  return {
    async save(input, actorId, branchIds = null) {
      if (!isMonth(input.month)) throw new AppError(400, 'INVALID_BUDGET_MONTH', 'Bulan anggaran harus berformat YYYY-MM');
      if (!categories.includes(input.category)) throw new AppError(400, 'INVALID_BUDGET_CATEGORY', 'Kategori anggaran tidak valid');
      const amount = Number(input.budgetAmount);
      if (!Number.isFinite(amount) || amount < 0 || amount > 99999999.99) {
        throw new AppError(400, 'INVALID_BUDGET_AMOUNT', 'Jumlah anggaran harus bernilai positif dan valid');
      }
      return transactionManager.run(async (transaction) => {
        const branch = await dataRepository.saveStoreBranchFindByPk(branchModel, input, transaction);
        if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
        assertBranch(branch.id, branchIds);
        const budgetMonth = monthDate(input.month);
        const [budget, created] = await dataRepository.saveBranchBudgetFindOrCreate(budgetModel, branch, budgetMonth, input, idGenerator, amount, actorId, transaction);
        if (!created) {
          await records.update(budget, {
            budgetAmount: amount.toFixed(2),
            notes: input.notes?.trim() || null,
            createdBy: actorId
          }, { transaction });
        }
        return plain(budget);
      });
    },

    async report({ month, branchId } = {}, branchIds = null) {
      if (!isMonth(month)) throw new AppError(400, 'INVALID_BUDGET_MONTH', 'Bulan laporan harus berformat YYYY-MM');
      if (branchId) assertBranch(branchId, branchIds);
      const start = monthDate(month);
      const nextMonth = new Date(`${start}T00:00:00.000Z`);
      nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
      const endExclusive = nextMonth.toISOString().slice(0, 10);
      const where = dataRepository.reportCondition(start, branchId, branchIds);
      const [budgets, actuals] = await Promise.all(dataRepository.reportCondition2(budgetModel, where, branchModel, sqlRepository, start, endExclusive, branchId, branchIds));
      const actualByKey = new Map(actuals.map((row) => [
        `${row.branchId}:${row.category}`,
        row
      ]));
      const result = [];
      const seen = new Set();
      for (const budgetRecord of budgets) {
        const budget = plain(budgetRecord);
        const key = `${budget.branchId}:${budget.category}`;
        const actual = actualByKey.get(key);
        const budgetAmount = Number(budget.budgetAmount);
        const actualAmount = Number(actual?.actual ?? 0);
        seen.add(key);
        result.push({
          branchId: budget.branchId,
          branchCode: budget.branch?.code,
          branchName: budget.branch?.name,
          month,
          category: budget.category,
          budgetAmount,
          actualAmount,
          varianceAmount: budgetAmount - actualAmount,
          utilizationPercent: budgetAmount === 0
            ? (actualAmount === 0 ? 0 : null)
            : Number((actualAmount / budgetAmount * 100).toFixed(2)),
          notes: budget.notes
        });
      }
      for (const actual of actuals) {
        const key = `${actual.branchId}:${actual.category}`;
        if (seen.has(key)) continue;
        result.push({
          branchId: actual.branchId,
          branchCode: actual.branchCode,
          branchName: actual.branchName,
          month,
          category: actual.category,
          budgetAmount: 0,
          actualAmount: Number(actual.actual),
          varianceAmount: -Number(actual.actual),
          utilizationPercent: null,
          notes: null
        });
      }
      return result.sort((left, right) =>
        left.branchName.localeCompare(right.branchName) || left.category.localeCompare(right.category)
      );
    },

    async list({ month, branchId } = {}, branchIds = null) {
      if (!isMonth(month)) throw new AppError(400, 'INVALID_BUDGET_MONTH', 'Bulan anggaran harus berformat YYYY-MM');
      if (branchId) assertBranch(branchId, branchIds);
      const rows = await dataRepository.listBranchBudgetFindAll(budgetModel, monthDate, month, branchId, branchIds, branchModel);
      return rows.map(plain);
    },

    categories
  };
}

export const branchBudgetService = createBranchBudgetService();
