import { Op } from 'sequelize';
import { AuditLog } from '../config/models.js';

export class AuditLogRepository {
  create(values) {
    return AuditLog.create(values);
  }

  findPage({ page, limit, userId, action, resourceType, outcome, from, to }) {
    const where = {};
    if (userId) where.userId = userId;
    if (action) where.action = action;
    if (resourceType) where.resourceType = resourceType;
    if (outcome) where.outcome = outcome;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt[Op.gte] = from;
      if (to) where.createdAt[Op.lt] = to;
    }

    return AuditLog.findAndCountAll({
      where,
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });
  }
}
