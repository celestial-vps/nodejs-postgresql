import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import { DailyReportRun } from '../config/models.js';

export class DailyReportRunRepository {
  async claim(reportDate, leaseSeconds = 600) {
    try {
      return await sequelize.transaction(async (transaction) => {
        const run = await DailyReportRun.findByPk(reportDate, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const now = new Date();
        if (run?.status === 'sent') return false;
        if (run && new Date(run.leaseUntil) > now) return false;

        const leaseUntil = new Date(now.getTime() + leaseSeconds * 1000);
        if (run) {
          await run.update({ status: 'sending', leaseUntil }, { transaction });
        } else {
          await DailyReportRun.create({
            reportDate,
            status: 'sending',
            leaseUntil
          }, { transaction });
        }
        return true;
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError) return false;
      throw error;
    }
  }

  markSent(reportDate) {
    return DailyReportRun.update({
      status: 'sent',
      sentAt: new Date(),
      lastError: null,
      leaseUntil: new Date()
    }, { where: { reportDate } });
  }

  release(reportDate, errorCode) {
    return DailyReportRun.update({
      status: 'sending',
      leaseUntil: new Date(0),
      lastError: String(errorCode).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300)
    }, { where: { reportDate, status: 'sending' } });
  }
}
