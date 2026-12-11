import { Op } from 'sequelize';
import { AuditLog } from '../config/models.js';

export class AuditLogRepository {
  create(values) {
    return AuditLog.create(values);
  }

  findPage({ page, limit, userId, action, resourceType, outcome, from, to }) {
    const where = this.buildWhere({ userId, action, resourceType, outcome, from, to });
    return AuditLog.findAndCountAll({
      where,
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });
  }

  findExportBatch({ userId, action, resourceType, outcome, from, to, after, limit }) {
    const where = this.buildWhere({ userId, action, resourceType, outcome, from, to });
    if (after) {
      where[Op.and] = [
        { [Op.or]: [
          { createdAt: { [Op.lt]: after.createdAt } },
          { [Op.and]: [{ createdAt: after.createdAt }, { id: { [Op.lt]: after.id } }] }
        ] }
      ];
    }
    return AuditLog.findAll({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit });
  }

  buildWhere({ userId, action, resourceType, outcome, from, to }) {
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

    return where;
  }
}
