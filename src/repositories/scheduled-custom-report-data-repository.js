import { Op } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { ScheduledCustomReport } from '../config/models.js';
/**
 * Sequelize model code of scheduled-custom-report-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ScheduledCustomReportDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { ScheduledCustomReport };
  listScheduledCustomReportFindAndCountAll(reportModel, branchIds, userId, limit, page) {
    return reportModel.findAndCountAll({
        ...(Array.isArray(branchIds) ? { where: {
          createdBy: userId,
          branchId: { [Op.in]: branchIds }
        } } : {}),
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  createScheduledCustomReportCreate(reportModel, input, createdBy) {
    return reportModel.create({
        id: randomUUID(),
        ...input,
        active: true,
        createdBy
      });
  }
  deactivateScheduledCustomReportFindOne(reportModel, id, branchIds, userId) {
    return reportModel.findOne({ where: {
        id,
        ...(Array.isArray(branchIds) ? { createdBy: userId, branchId: { [Op.in]: branchIds } } : {})
      } });
  }
}
