import { Op, cast, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchOperatingExpense, StoreBranch } from '../config/models.js';

/** Data access for branch-budget-service.js: actual operating expenses to compare with branch budgets. */
export class BranchBudgetRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Actual expenses per branch and category in [start, endExclusive), optionally one branch and/or a branch list. */
  report(params = {}, transaction = undefined) {
    const where = { expenseDate: { [Op.gte]: params.start, [Op.lt]: params.endExclusive } };
    const branchConditions = [];
    if (params.branchId != null) branchConditions.push({ branchId: params.branchId });
    if (Array.isArray(params.branchIds)) branchConditions.push({ branchId: { [Op.in]: params.branchIds } });
    if (branchConditions.length) where[Op.and] = branchConditions;
    return BranchOperatingExpense.findAll({
      attributes: ['branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'category',
        [cast(cast(fn('SUM', col('BranchOperatingExpense.amount')), 'numeric(14,2)'), 'text'), 'actual']],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }],
      where, group: [col('BranchOperatingExpense.branch_id'), col('branch.code'), col('branch.name'), col('BranchOperatingExpense.category')], raw: true, transaction
    });
  }
}
