import { col } from 'sequelize';
import { sequelize } from '../config/database.js';
import { BranchDailyClosure, StoreBranch } from '../config/models.js';

/**
 * Data access of daily-report-cron.js. Methods are named after the function that uses them.
 */
export class DailyReportRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Every branch closure of the report date with its branch code and name, ordered by branch name. */
  listBranchClosures(params = {}, transaction = undefined) {
    return BranchDailyClosure.findAll({
      attributes: [[col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'summary', 'closingNote'],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }],
      where: { businessDate: params.reportDate },
      order: [[{ model: StoreBranch, as: 'branch' }, 'name', 'ASC']],
      raw: true,
      transaction
    });
  }
}
