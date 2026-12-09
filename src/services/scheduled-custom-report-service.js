import { randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { ScheduledCustomReport } from '../config/models.js';
import { AppError } from '../utils/errors.js';

export function createScheduledCustomReportService({
  reportModel = ScheduledCustomReport,
  smtpConfigured = Boolean(config.smtp)
} = {}) {
  return {
    async list({ page = 1, limit = 20 } = {}) {
      const result = await reportModel.findAndCountAll({
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
      return {
        data: result.rows,
        pagination: { page, limit, total: result.count }
      };
    },

    async create(input, createdBy) {
      if (!smtpConfigured) {
        throw new AppError(503, 'REPORT_EMAIL_NOT_CONFIGURED', 'Konfigurasi email SMTP diperlukan untuk menjadwalkan laporan');
      }
      return reportModel.create({
        id: randomUUID(),
        ...input,
        active: true,
        createdBy
      });
    },

    async deactivate(id) {
      const report = await reportModel.findByPk(id);
      if (!report) throw new AppError(404, 'SCHEDULED_REPORT_NOT_FOUND', 'Jadwal laporan tidak ditemukan');
      if (report.active) await report.update({ active: false });
      return report;
    }
  };
}

export const scheduledCustomReportService = createScheduledCustomReportService();
