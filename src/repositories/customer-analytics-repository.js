import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
/**
 * SQL of customer-analytics-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class CustomerAnalyticsRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  async rows(sql, replacements) {
    return (await this.db.query(sql, { replacements }))[0];
  }
  offsetSegmented(fragments, params = {}, transaction = undefined) {
    return this.db.query(`${fragments[0]}
           SELECT * FROM segmented
           ORDER BY "lifetimeValue" DESC, "lastPurchaseDate" DESC, id
           LIMIT :limit OFFSET :offset`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  offsetSegmented2(fragments, params = {}, transaction = undefined) {
    return this.db.query(`${fragments[0]}
           SELECT segment, COUNT(*)::integer AS customers,
                  COALESCE(SUM("lifetimeValue"), 0)::numeric(14, 2) AS "lifetimeValue"
           FROM segmented
           GROUP BY segment`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
}
