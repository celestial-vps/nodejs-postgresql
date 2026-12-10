import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchOperatingExpense, StoreBranch } from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  db = sequelize,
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
    async create(input, actorId, branchIds = null) {
      if (!categories.has(input.category)) {
        throw new AppError(400, 'INVALID_BRANCH_EXPENSE_CATEGORY', 'Kategori biaya cabang tidak valid');
      }
      const branch = await branchModel.findByPk(input.branchId);
      if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
      assertBranch(branch.id, branchIds);
      return expenseModel.create({
        id: idGenerator(),
        branchId: input.branchId,
        category: input.category,
        description: input.description.trim(),
        amount: Number(input.amount).toFixed(2),
        expenseDate: input.expenseDate,
        reference: input.reference?.trim() || null,
        notes: input.notes?.trim() || null,
        createdBy: actorId
      });
    },

    async list({ page = 1, limit = 20, branchId, category, from, to } = {}, branchIds = null) {
      if (branchId) assertBranch(branchId, branchIds);
      const where = {
        ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}),
        ...(category && category !== 'all' ? { category } : {}),
        ...(from || to ? {
          expenseDate: {
            ...(from ? { [Op.gte]: from } : {}),
            ...(to ? { [Op.lte]: to } : {})
          }
        } : {})
      };
      const result = await expenseModel.findAndCountAll({
        where,
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
        order: [['expenseDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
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
      const rows = await db.query(
        `SELECT e.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
                e.category, to_char(date_trunc('month', e.expense_date), 'YYYY-MM') AS month,
                COUNT(*)::integer AS "entryCount",
                SUM(e.amount)::numeric(14,2)::text AS total
         FROM branch_operating_expenses e
         JOIN store_branches b ON b.id = e.branch_id
         WHERE e.expense_date >= $from AND e.expense_date <= $to
           AND ($branchId::uuid IS NULL OR e.branch_id = $branchId)
           AND ($branchIds::uuid[] IS NULL OR e.branch_id = ANY($branchIds::uuid[]))
         GROUP BY e.branch_id, b.code, b.name, e.category, date_trunc('month', e.expense_date)
         ORDER BY month, b.name, e.category`,
        { bind: { from, to, branchId: branchId ?? null, branchIds: Array.isArray(branchIds) ? branchIds : null }, type: QueryTypes.SELECT }
      );
      return rows.map((row) => ({
        ...row,
        entryCount: Number(row.entryCount),
        total: Number(row.total)
      }));
    }
  };
}

export const branchOperatingCostService = createBranchOperatingCostService();
