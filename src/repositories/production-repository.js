import { Op, Sequelize, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { ProductionWorkOrder } from '../config/models.js';
/**
 * SQL of production-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class ProductionRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Reference of a scheduled or running work order whose time window overlaps [scheduledAt, scheduledAt + duration)
   * and that uses the same operator or any of the same equipment; null when there is none.
   */
  statement(params = {}, transaction = undefined) {
    const start = new Date(params.scheduledAt);
    const end = new Date(start.getTime() + Number(params.duration) * 60 * 1000);
    const sameResource = [{ equipmentIds: { [Op.overlap]: params.equipmentIds ?? [] } }];
    if (params.operatorId != null) sameResource.push({ operatorId: params.operatorId });
    return ProductionWorkOrder.findOne({
      attributes: ['reference'],
      where: {
        status: ['scheduled', 'in_progress'],
        scheduledAt: { [Op.lt]: end },
        [Op.and]: [
          Sequelize.where(literal("\"ProductionWorkOrder\".\"scheduled_at\" + (\"ProductionWorkOrder\".\"estimated_duration_minutes\" * interval '1 minute')"), { [Op.gt]: start }),
          { [Op.or]: sameResource }
        ]
      },
      raw: true,
      transaction
    });
  }
}
