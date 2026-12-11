import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const hash = (token) => createHash('sha256').update(token).digest('hex');

export const publicOrderTrackingService = {
  async getQueueEstimate(branchId) {
    const [row] = await sequelize.query(`WITH branch AS (
        SELECT id FROM store_branches WHERE id=:branchId AND active=true
      ), registers AS (
        SELECT COUNT(DISTINCT cs.id)::integer AS active_registers
        FROM branch b JOIN inventory_warehouses w ON w.branch_id=b.id
        JOIN cashier_shifts cs ON cs.warehouse_id=w.id AND cs.status='open'
      ), queue AS (
        SELECT COUNT(*)::integer AS waiting_orders
        FROM branch b JOIN sales s ON s.status='waiting' AND s.cashier_shift_id IS NOT NULL
        JOIN cashier_shifts cs ON cs.id=s.cashier_shift_id JOIN inventory_warehouses w ON w.id=cs.warehouse_id AND w.branch_id=b.id
        WHERE s.created_at>now()-interval '2 hours'
      ), service_time AS (
        SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (s.finished_at-s.created_at))/60),5)::numeric AS average_minutes
        FROM branch b JOIN sales s ON s.status='done' AND s.finished_at IS NOT NULL AND s.created_at>now()-interval '30 days'
        JOIN cashier_shifts cs ON cs.id=s.cashier_shift_id JOIN inventory_warehouses w ON w.id=cs.warehouse_id AND w.branch_id=b.id
      ) SELECT r.active_registers AS "activeRegisters",q.waiting_orders AS "waitingOrders",
          ROUND(st.average_minutes::numeric,1) AS "averageServiceMinutes",
          CASE WHEN r.active_registers=0 THEN NULL ELSE CEIL(q.waiting_orders*st.average_minutes/r.active_registers)::integer END AS "estimatedWaitMinutes",
          now() AS "asOf"
        FROM branch CROSS JOIN registers r CROSS JOIN queue q CROSS JOIN service_time st`, {
      replacements: { branchId }, type: QueryTypes.SELECT
    });
    if (!row) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    return row;
  },
  async createLink({ saleId, createdBy }) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await sequelize.query(`INSERT INTO sale_public_tracking_links (id,sale_id,token_hash,expires_at,created_by)
      VALUES (:id,:saleId,:tokenHash,:expiresAt,:createdBy)
      ON CONFLICT (sale_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,
        created_by=EXCLUDED.created_by,created_at=now()`, {
      replacements: { id: randomUUID(), saleId, tokenHash: hash(token), expiresAt, createdBy }
    });
    return { token, expiresAt };
  },
  async getStatus(token) {
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(String(token ?? ''))) throw new AppError(404, 'TRACKING_NOT_FOUND', 'Tautan pelacakan tidak ditemukan atau sudah kedaluwarsa');
    const [row] = await sequelize.query(`SELECT s.id AS "orderId",s.status AS "paymentStatus",s.fulfillment_type AS "fulfillmentType",
      COALESCE(f.status,'pending') AS "fulfillmentStatus",f.carrier,
      COALESCE(json_agg(json_build_object('carrier',sh.carrier,'trackingNumber',sh.tracking_number,'status',sh.status,'shippedAt',sh.shipped_at,'deliveredAt',sh.delivered_at))
        FILTER (WHERE sh.id IS NOT NULL),'[]'::json) AS shipments,
      l.expires_at AS "expiresAt"
      FROM sale_public_tracking_links l
      JOIN sales s ON s.id=l.sale_id
      LEFT JOIN fulfillment_orders f ON f.sale_id=s.id
      LEFT JOIN fulfillment_shipments sh ON sh.fulfillment_order_id=f.id
      WHERE l.token_hash=:tokenHash AND l.expires_at>now()
      GROUP BY s.id,f.id,l.expires_at`, {
      replacements: { tokenHash: hash(token) }, type: QueryTypes.SELECT
    });
    if (!row) throw new AppError(404, 'TRACKING_NOT_FOUND', 'Tautan pelacakan tidak ditemukan atau sudah kedaluwarsa');
    return row;
  }
};
