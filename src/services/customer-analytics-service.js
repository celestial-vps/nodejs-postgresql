import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export function createCustomerAnalyticsService(db = sequelize) {
  return {
    async getRfm({
      asOf = new Date().toISOString().slice(0, 10),
      page = 1,
      limit = 100
    } = {}) {
      const scoredCustomers = `WITH customer_metrics AS (
           SELECT c.id, c.name, c.customer_code AS "customerCode",
                  MAX(s.created_at)::date AS "lastPurchaseDate",
                  COUNT(s.id)::integer AS frequency,
                  COALESCE(SUM(s.total), 0)::numeric(14, 2) AS "lifetimeValue"
           FROM customers c
           JOIN sales s ON s.customer_id = c.id
             AND s.status = 'done'
             AND s.created_at < (CAST(:asOf AS date) + INTERVAL '1 day')
           WHERE c.active = true
           GROUP BY c.id, c.name, c.customer_code
         ), scored AS (
           SELECT customer_metrics.*,
                  (CAST(:asOf AS date) - "lastPurchaseDate")::integer AS "recencyDays",
                  6 - NTILE(5) OVER (ORDER BY "lastPurchaseDate" DESC) AS "recencyScore",
                  NTILE(5) OVER (ORDER BY frequency) AS "frequencyScore",
                  NTILE(5) OVER (ORDER BY "lifetimeValue") AS "monetaryScore"
           FROM customer_metrics
         ), segmented AS (
         SELECT scored.*,
                ("recencyScore"::text || "frequencyScore"::text || "monetaryScore"::text) AS "rfmScore",
                CASE
                  WHEN "recencyScore" >= 4 AND "frequencyScore" >= 4 AND "monetaryScore" >= 4 THEN 'champions'
                  WHEN "recencyScore" >= 3 AND "frequencyScore" >= 4 THEN 'loyal'
                  WHEN "recencyScore" >= 4 AND "frequencyScore" <= 2 THEN 'new'
                  WHEN "recencyScore" <= 2 AND "frequencyScore" >= 3 THEN 'at_risk'
                  WHEN "recencyScore" <= 2 THEN 'dormant'
                  ELSE 'promising'
                END AS segment
         FROM scored
         )`;
      const replacements = { asOf, limit, offset: (page - 1) * limit };
      const [data, segmentRows] = await Promise.all([
        db.query(
          `${scoredCustomers}
           SELECT * FROM segmented
           ORDER BY "lifetimeValue" DESC, "lastPurchaseDate" DESC, id
           LIMIT :limit OFFSET :offset`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `${scoredCustomers}
           SELECT segment, COUNT(*)::integer AS customers,
                  COALESCE(SUM("lifetimeValue"), 0)::numeric(14, 2) AS "lifetimeValue"
           FROM segmented
           GROUP BY segment`,
          { replacements, type: QueryTypes.SELECT }
        )
      ]);
      const segments = new Map();
      for (const segment of segmentRows) {
        segments.set(segment.segment, {
          customers: Number(segment.customers),
          lifetimeValue: Number(segment.lifetimeValue)
        });
      }
      const customerCount = [...segments.values()].reduce((total, segment) => total + segment.customers, 0);
      return {
        asOf,
        customerCount,
        lifetimeValueTotal: [...segments.values()].reduce((total, segment) => total + segment.lifetimeValue, 0),
        segments: Object.fromEntries(segments),
        pagination: { page, limit, total: customerCount },
        data
      };
    }
  };
}

const service = createCustomerAnalyticsService();
export const getCustomerRfm = (...args) => service.getRfm(...args);
