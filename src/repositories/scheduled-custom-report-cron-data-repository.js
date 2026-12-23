import { ScheduledCustomReport } from '../config/models.js';
/**
 * Sequelize model code of scheduled-custom-report-cron.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ScheduledCustomReportCronDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { ScheduledCustomReport };
  claimScheduledCustomReportFindByPk(reportModel, reportId, transaction) {
    return reportModel.findByPk(reportId, {
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  runReportScheduledCustomReportUpdate(reportModel, now, report, period) {
    return reportModel.update({ lastRunAt: now }, { where: { id: report.id, lastRunPeriod: period.key } });
  }
  runReportScheduledCustomReportUpdate2(reportModel, report, period) {
    return reportModel.update({ lastRunPeriod: null }, { where: { id: report.id, lastRunPeriod: period.key } });
  }
  runDueScheduledCustomReportFindAll(reportModel) {
    return reportModel.findAll({ where: { active: true } });
  }
}
