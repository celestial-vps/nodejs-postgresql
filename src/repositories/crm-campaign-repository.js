import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
/**
 * SQL of crm-campaign-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class CrmCampaignRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  async rows(sql, replacements) {
    return (await this.db.query(sql, { replacements }))[0];
  }
  list(params = {}, transaction = undefined) {
    return this.db.query(`SELECT promotion_id AS "promotionId",
      COUNT(*)::integer AS conversions, COUNT(DISTINCT customer_id)::integer AS "uniqueCustomers",
      COALESCE(SUM(total),0)::numeric(14,2) AS "attributedSales"
      FROM sales WHERE status='done' AND promotion_id IN (:promotionIds) GROUP BY promotion_id`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  audienceFor(fragments, params = {}, transaction = undefined) {
    return this.db.query(`${fragments[0]}
    SELECT s.id, s.name, s.customer_code AS "customerCode", s.email, s.phone,
      s.last_purchase_date AS "lastPurchaseDate", s.lifetime_value AS "lifetimeValue", s.segment
    FROM segmented s
    JOIN customer_marketing_preferences mp ON mp.customer_id=s.id AND mp.channel=:channel AND mp.consent=true
    JOIN customers c ON c.id=s.id
    WHERE s.segment=:segment AND ${fragments[1]}
    ORDER BY s.lifetime_value DESC, s.last_purchase_date DESC ${fragments[2]}`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  audienceCount(fragments, params = {}, transaction = undefined) {
    return this.db.query(`${fragments[0]}
    SELECT COUNT(*)::integer AS count FROM segmented s
    JOIN customer_marketing_preferences mp ON mp.customer_id=s.id AND mp.channel=:channel AND mp.consent=true
    JOIN customers c ON c.id=s.id WHERE s.segment=:segment AND ${fragments[1]}`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
}
