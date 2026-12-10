import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchBudget, BranchOperatingExpense, StoreBranch } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const categories = ['rent', 'utilities', 'maintenance', 'supplies', 'logistics', 'marketing', 'other'];
const monthDate = (month) => `${month}-01`;
const isMonth = (month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const plain = (row) => row?.get ? row.get({ plain: true }) : row;

export function createBranchBudgetService({
  db = sequelize,
  budgetModel = BranchBudget,
  expenseModel = BranchOperatingExpense,
  branchModel = StoreBranch,
  idGenerator = randomUUID
} = {}) {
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
      return db.transaction(async (transaction) => {
        const branch = await branchModel.findByPk(input.branchId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
        assertBranch(branch.id, branchIds);
        const budgetMonth = monthDate(input.month);
        const [budget, created] = await budgetModel.findOrCreate({
          where: { branchId: branch.id, budgetMonth, category: input.category },
          defaults: {
            id: idGenerator(),
            branchId: branch.id,
            budgetMonth,
            category: input.category,
            budgetAmount: amount.toFixed(2),
            notes: input.notes?.trim() || null,
            createdBy: actorId
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!created) {
          await budget.update({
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
      const where = {
        budgetMonth: start,
        ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
      };
      const [budgets, actuals] = await Promise.all([
        budgetModel.findAll({
          where,
          include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
          order: [['branchId', 'ASC'], ['category', 'ASC']]
        }),
        db.query(`
          SELECT e.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
                 e.category, SUM(e.amount)::numeric(14,2)::text AS actual
          FROM branch_operating_expenses e
          JOIN store_branches b ON b.id = e.branch_id
          WHERE e.expense_date >= $start AND e.expense_date < $endExclusive
            AND ($branchId::uuid IS NULL OR e.branch_id = $branchId)
            AND ($branchIds::uuid[] IS NULL OR e.branch_id = ANY($branchIds::uuid[]))
          GROUP BY e.branch_id, b.code, b.name, e.category
        `, {
          bind: { start, endExclusive, branchId: branchId ?? null, branchIds: Array.isArray(branchIds) ? branchIds : null },
          type: QueryTypes.SELECT
        })
      ]);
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
      const rows = await budgetModel.findAll({
        where: {
          budgetMonth: monthDate(month),
          ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
        },
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
        order: [['branchId', 'ASC'], ['category', 'ASC']]
      });
      return rows.map(plain);
    },

    categories
  };
}

export const branchBudgetService = createBranchBudgetService();
