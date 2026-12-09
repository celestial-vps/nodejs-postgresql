import { AuditLogRepository } from '../repositories/audit-log-repository.js';
import { AppError } from '../utils/errors.js';

const repository = new AuditLogRepository();
const exportBatchSize = 100;
const exportRowLimit = 10000;

export function createAuditLogService({ auditRepository = repository } = {}) {
  return {
    async list(query) {
      const { count, rows } = await auditRepository.findPage(query);
      return {
        data: rows,
        pagination: { page: query.page, limit: query.limit, total: count }
      };
    },

    async export(query) {
      if (!query.from || !query.to) {
        throw new AppError(400, 'AUDIT_EXPORT_RANGE_REQUIRED', 'Tanggal mulai dan akhir wajib dipilih untuk ekspor audit');
      }
      const endExclusive = new Date(`${query.to}T00:00:00.000Z`);
      endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
      const exportQuery = { ...query, to: endExclusive };
      const firstPage = await auditRepository.findPage({
        ...exportQuery,
        page: 1,
        limit: exportBatchSize
      });
      if (firstPage.count > exportRowLimit) {
        throw new AppError(413, 'AUDIT_EXPORT_TOO_LARGE', `Rentang ini mencakup lebih dari ${exportRowLimit} log; persempit rentang tanggal`);
      }
      const rows = [...firstPage.rows];
      const pageCount = Math.ceil(firstPage.count / exportBatchSize);
      for (let page = 2; page <= pageCount; page += 1) {
        const result = await auditRepository.findPage({
          ...exportQuery,
          page,
          limit: exportBatchSize
        });
        rows.push(...result.rows);
      }
      return rows;
    }
  };
}

const service = createAuditLogService();
export const listAuditLogs = (...args) => service.list(...args);
export const exportAuditLogs = (...args) => service.export(...args);
