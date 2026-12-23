import { Op, cast, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchOperatingExpense, StoreBranch } from '../config/models.js';

/** Data access for branch-operating-cost-service.js: monthly operating expense totals. */
export class BranchOperatingCostRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Expenses per branch, category and month (`YYYY-MM`) in the period, by month, branch name and category. */
  statement(params = {}, transaction = undefined) {
    const month = literal(`date_trunc('month', "BranchOperatingExpense"."expense_date")`);
    const where = { expenseDate: { [Op.between]: [params.from, params.to] } };
    const branchConditions = [];
    if (params.branchId != null) branchConditions.push({ branchId: params.branchId });
    if (Array.isArray(params.branchIds)) branchConditions.push({ branchId: { [Op.in]: params.branchIds } });
    if (branchConditions.length) where[Op.and] = branchConditions;
    return BranchOperatingExpense.findAll({
      attributes: ['branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'category', [fn('to_char', month, 'YYYY-MM'), 'month'],
        [fn('COUNT', col('BranchOperatingExpense.id')), 'entryCount'], [cast(cast(fn('SUM', col('BranchOperatingExpense.amount')), 'numeric(14,2)'), 'text'), 'total']],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }],
      where,
      group: [col('BranchOperatingExpense.branch_id'), col('branch.code'), col('branch.name'), col('BranchOperatingExpense.category'), month],
      order: [[literal('"month"'), 'ASC'], [col('branch.name'), 'ASC'], [col('BranchOperatingExpense.category'), 'ASC']], raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, entryCount: Number(row.entryCount) })));
  }
}
