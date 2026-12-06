import { AuditLogRepository } from '../repositories/audit-log-repository.js';

const repository = new AuditLogRepository();

export function createAuditLogService({ auditRepository = repository } = {}) {
  return {
    async list(query) {
      const { count, rows } = await auditRepository.findPage(query);
      return {
        data: rows,
        pagination: { page: query.page, limit: query.limit, total: count }
      };
    }
  };
}

const service = createAuditLogService();
export const listAuditLogs = (...args) => service.list(...args);
