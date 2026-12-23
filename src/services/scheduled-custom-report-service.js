import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { ScheduledCustomReportDataRepository } from '../repositories/scheduled-custom-report-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ScheduledCustomReportDataRepository();

export function createScheduledCustomReportService({
  reportModel = ScheduledCustomReportDataRepository.models.ScheduledCustomReport,
  smtpConfigured = Boolean(config.smtp)
} = {}) {
  return {
    async list({ page = 1, limit = 20, branchIds = null, userId } = {}) {
      const result = await dataRepository.listScheduledCustomReportFindAndCountAll(reportModel, branchIds, userId, limit, page);
      return {
        data: result.rows,
        pagination: { page, limit, total: result.count }
      };
    },

    async create(input, createdBy) {
      if (!smtpConfigured) {
        throw new AppError(503, 'REPORT_EMAIL_NOT_CONFIGURED', 'Konfigurasi email SMTP diperlukan untuk menjadwalkan laporan');
      }
      return dataRepository.createScheduledCustomReportCreate(reportModel, input, createdBy);
    },

    async deactivate(id, userId, branchIds = null) {
      const report = await dataRepository.deactivateScheduledCustomReportFindOne(reportModel, id, branchIds, userId);
      if (!report) throw new AppError(404, 'SCHEDULED_REPORT_NOT_FOUND', 'Jadwal laporan tidak ditemukan');
      if (report.active) await records.update(report, { active: false });
      return report;
    }
  };
}

export const scheduledCustomReportService = createScheduledCustomReportService();
