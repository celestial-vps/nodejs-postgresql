import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createBusinessRiskService({ db = sequelize } = {}) {
  db = new Proxy(db, {
    get(target, property) {
      if (property === 'query') {
        return (sql, options = {}) => {
          const replacements = options.replacements ?? {};
          if (!Array.isArray(replacements.branchIds)) return target.query(sql, options);
          return target.query(sql, {
            ...options,
            replacements: { ...replacements, branchIds: `{${replacements.branchIds.join(',')}}` }
          });
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });

  async function requireRisk(id, branchIds, transaction) {
    const [risk] = await db.query(`SELECT * FROM business_risk_registers
      WHERE id=:id AND (:branchIds::uuid[] IS NULL OR branch_id=ANY(:branchIds::uuid[])) FOR UPDATE`, {
      replacements: { id, branchIds }, type: QueryTypes.SELECT, transaction
    });
    if (!risk) throw new AppError(404, 'BUSINESS_RISK_NOT_FOUND', 'Risiko tidak ditemukan');
    return risk;
  }

  async function recordEvent(risk, action, actorId, reason, transaction) {
    await db.query(`INSERT INTO business_risk_register_events(id,risk_id,action,reason,snapshot,changed_by)
      VALUES(:id,:riskId,:action,:reason,CAST(:snapshot AS jsonb),:actorId)`, {
      replacements: { id: randomUUID(), riskId: risk.id, action, reason: reason || null,
        snapshot: JSON.stringify(risk), actorId }, transaction
    });
  }

  return {
    async listRisks(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return db.query(`SELECT r.id,r.branch_id AS "branchId",b.code AS "branchCode",b.name AS "branchName",
          r.title,r.category,r.severity,r.likelihood,(r.severity*r.likelihood)::integer AS "riskScore",
          r.owner_user_id AS "ownerUserId",u.name AS "ownerName",r.mitigation,r.review_due_at AS "reviewDueAt",
          r.status,r.updated_at AS "updatedAt",
          (r.review_due_at<current_date AND r.status<>'resolved') AS overdue
        FROM business_risk_registers r LEFT JOIN store_branches b ON b.id=r.branch_id
        LEFT JOIN users u ON u.id=r.owner_user_id
        WHERE (:branchIds::uuid[] IS NULL OR r.branch_id IS NULL OR r.branch_id=ANY(:branchIds::uuid[]))
        ORDER BY (r.review_due_at<current_date AND r.status<>'resolved') DESC,r.severity*r.likelihood DESC,r.updated_at DESC`, {
        replacements: { branchIds }, type: QueryTypes.SELECT
      });
    },

    async createRisk(input, actorId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Tidak ada akses cabang');
      if (input.branchId && Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === input.branchId.toLowerCase())) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      const id = randomUUID();
      return db.transaction(async (transaction) => {
        const [risk] = await db.query(`INSERT INTO business_risk_registers
            (id,branch_id,title,category,severity,likelihood,owner_user_id,mitigation,review_due_at,status,created_by,updated_by)
          VALUES(:id,:branchId,:title,:category,:severity,:likelihood,:ownerUserId,:mitigation,:reviewDueAt,:status,:actorId,:actorId)
          RETURNING id,branch_id AS "branchId",title,category,severity,likelihood,owner_user_id AS "ownerUserId",
            mitigation,review_due_at AS "reviewDueAt",status,created_at AS "createdAt",updated_at AS "updatedAt"`, {
          replacements: { id, ...input, branchId: input.branchId ?? null, ownerUserId: input.ownerUserId ?? null,
            reviewDueAt: input.reviewDueAt ?? null, actorId }, type: QueryTypes.SELECT, transaction
        });
        await recordEvent(risk, 'created', actorId, null, transaction);
        return risk;
      });
    },

    async updateRisk(id, input, actorId, branchIds = null) {
      if (input.branchId && Array.isArray(branchIds) && !branchIds.some((branchId) => String(branchId).toLowerCase() === input.branchId.toLowerCase())) {
        throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      }
      return db.transaction(async (transaction) => {
        const before = await requireRisk(id, branchIds, transaction);
        const fields = ['branchId','title','category','severity','likelihood','ownerUserId','mitigation','reviewDueAt','status'];
        const replacements = { id, actorId, reason: input.reason ?? null };
        const assignments = fields.map((field) => {
          const column = field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
          replacements[`has_${field}`] = Object.hasOwn(input, field);
          replacements[field] = input[field] ?? null;
          return `${column}=CASE WHEN :has_${field} THEN :${field} ELSE ${column} END`;
        });
        const [risk] = await db.query(`UPDATE business_risk_registers SET ${assignments.join(',')},updated_by=:actorId,updated_at=now()
          WHERE id=:id RETURNING id,branch_id AS "branchId",title,category,severity,likelihood,owner_user_id AS "ownerUserId",
            mitigation,review_due_at AS "reviewDueAt",status,created_at AS "createdAt",updated_at AS "updatedAt"`, {
          replacements, type: QueryTypes.SELECT, transaction
        });
        await recordEvent(risk, 'updated', actorId, input.reason || 'Perubahan risiko dicatat', transaction);
        return { ...risk, previous: { severity: before.severity, likelihood: before.likelihood, status: before.status } };
      });
    },

    async riskHistory(id, branchIds = null) {
      await requireRisk(id, branchIds);
      return db.query(`SELECT e.id,e.action,e.reason,e.snapshot,e.changed_by AS "changedBy",u.name AS "changedByName",e.created_at AS "createdAt"
        FROM business_risk_register_events e LEFT JOIN users u ON u.id=e.changed_by
        WHERE e.risk_id=:id ORDER BY e.created_at DESC`, { replacements: { id }, type: QueryTypes.SELECT });
    },

    async dependencyMap(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { branches: [], warehouses: [], suppliers: [], channels: [] };
      const filters = { branchIds };
      const [branches, warehouses, suppliers, channels] = await Promise.all([
        db.query(`SELECT b.id,b.code,b.name,COALESCE(wh.warehouses,0)::integer AS warehouses,
            COALESCE(st.products,0)::integer AS products,COALESCE(bs.revenue90d,0)::numeric(16,2) AS revenue90d,
            COALESCE(st.stock_value,0)::numeric(16,2) AS stockValue
          FROM store_branches b
          LEFT JOIN (SELECT branch_id,COUNT(*) AS warehouses FROM inventory_warehouses WHERE active=true GROUP BY branch_id) wh ON wh.branch_id=b.id
          LEFT JOIN (SELECT w.branch_id,SUM(s.subtotal-s.discount_amount) AS revenue90d FROM sales s
            JOIN inventory_warehouses w ON w.id=s.warehouse_id WHERE s.status='done' AND s.created_at>=now()-interval '90 days'
            GROUP BY w.branch_id) bs ON bs.branch_id=b.id
          LEFT JOIN (SELECT w.branch_id,COUNT(DISTINCT ib.product_id) AS products,SUM(ib.on_hand*ib.average_cost) AS stock_value
            FROM inventory_balances ib JOIN inventory_locations l ON l.id=ib.location_id
            JOIN inventory_warehouses w ON w.id=l.warehouse_id WHERE ib.item_type='product' GROUP BY w.branch_id) st ON st.branch_id=b.id
          WHERE b.active=true AND (:branchIds::uuid[] IS NULL OR b.id=ANY(:branchIds::uuid[]))
          ORDER BY revenue90d DESC`, { replacements: filters, type: QueryTypes.SELECT }),
        db.query(`SELECT w.id,w.code,w.name,b.id AS "branchId",b.name AS "branchName",
            COUNT(DISTINCT ib.product_id)::integer AS products,
            COALESCE(SUM(ib.on_hand*ib.average_cost),0)::numeric(16,2) AS stockValue,
            COALESCE(SUM(ib.reserved*ib.average_cost),0)::numeric(16,2) AS reservedValue
          FROM inventory_warehouses w JOIN store_branches b ON b.id=w.branch_id
          LEFT JOIN inventory_locations l ON l.warehouse_id=w.id
          LEFT JOIN inventory_balances ib ON ib.location_id=l.id AND ib.item_type='product'
          WHERE w.active=true AND (:branchIds::uuid[] IS NULL OR b.id=ANY(:branchIds::uuid[]))
          GROUP BY w.id,w.code,w.name,b.id,b.name ORDER BY stockValue DESC`, { replacements: filters, type: QueryTypes.SELECT }),
        db.query(`SELECT v.id,v.name,COUNT(DISTINCT CASE WHEN :branchIds::uuid[] IS NULL OR sales.product_id IS NOT NULL OR stock.product_id IS NOT NULL THEN p.id END)::integer AS products,
            COALESCE(SUM(sales.revenue),0)::numeric(16,2) AS revenue90d,
            COALESCE(SUM(stock.stock_value),0)::numeric(16,2) AS stockValue
          FROM vendors v LEFT JOIN products p ON p.vendor_id=v.id
          LEFT JOIN (SELECT si.product_id,SUM(si.line_total) AS revenue FROM sale_items si JOIN sales s ON s.id=si.sale_id
            JOIN inventory_warehouses w ON w.id=s.warehouse_id
            WHERE s.status='done' AND s.created_at>=now()-interval '90 days'
              AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[])) GROUP BY si.product_id) sales ON sales.product_id=p.id
          LEFT JOIN (SELECT ib.product_id,SUM(ib.on_hand*ib.average_cost) AS stock_value FROM inventory_balances ib
            JOIN inventory_locations l ON l.id=ib.location_id JOIN inventory_warehouses w ON w.id=l.warehouse_id
            WHERE ib.item_type='product' AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[])) GROUP BY ib.product_id) stock ON stock.product_id=p.id
          WHERE v.active=true AND (:branchIds::uuid[] IS NULL OR sales.product_id IS NOT NULL OR stock.product_id IS NOT NULL)
          GROUP BY v.id,v.name ORDER BY stockValue DESC LIMIT 100`, { replacements: filters, type: QueryTypes.SELECT }),
        db.query(`SELECT channel,COUNT(*)::integer AS transactions,SUM(subtotal-discount_amount)::numeric(16,2) AS revenue90d
          FROM sales WHERE status='done' AND created_at>=now()-interval '90 days'
            AND (:branchIds::uuid[] IS NULL OR EXISTS (SELECT 1 FROM inventory_warehouses w WHERE w.id=sales.warehouse_id AND w.branch_id=ANY(:branchIds::uuid[])))
          GROUP BY channel ORDER BY revenue90d DESC`, { replacements: filters, type: QueryTypes.SELECT })
      ]);
      return { generatedAt: new Date().toISOString(), branches, warehouses, suppliers, channels };
    },

    async simulateWarehouseClosure(warehouseId, branchIds = null) {
      const [warehouse] = await db.query(`SELECT w.id,w.name,w.branch_id AS "branchId" FROM inventory_warehouses w
        WHERE w.id=:warehouseId AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[]))`, {
        replacements: { warehouseId, branchIds }, type: QueryTypes.SELECT
      });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
      const items = await db.query(`WITH stock AS (
          SELECT ib.product_id,w.id AS warehouse_id,SUM(ib.on_hand) AS qty,
            SUM(GREATEST(ib.on_hand-ib.reserved,0)) AS available,SUM(ib.on_hand*ib.average_cost) AS value
          FROM inventory_balances ib JOIN inventory_locations l ON l.id=ib.location_id
          JOIN inventory_warehouses w ON w.id=l.warehouse_id WHERE ib.item_type='product'
            AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[]))
          GROUP BY ib.product_id,w.id
        ), demand AS (
          SELECT si.product_id,SUM(si.quantity)::numeric AS sold90d FROM sale_items si JOIN sales s ON s.id=si.sale_id
          WHERE s.status='done' AND s.created_at>=now()-interval '90 days' AND s.warehouse_id=:warehouseId GROUP BY si.product_id
        )
        SELECT p.id AS "productId",p.sku,p.name,(COUNT(*) OVER())::integer AS "totalAffectedSkus",
          (SUM(COALESCE(closed.value,0)) OVER())::numeric(16,2) AS "totalAffectedStockValue",
          (COUNT(*) FILTER (WHERE GREATEST(COALESCE(demand.sold90d,0)-COALESCE(alternate.qty,0),0)>0) OVER())::integer AS "totalUncoveredSkus",
          COALESCE(closed.qty,0) AS "closedWarehouseStock",
          COALESCE(closed.value,0)::numeric(16,2) AS "affectedStockValue",
          COALESCE(alternate.qty,0) AS "alternateWarehouseStock",COALESCE(demand.sold90d,0) AS "soldAtWarehouse90d",
          GREATEST(COALESCE(demand.sold90d,0)-COALESCE(alternate.qty,0),0) AS "potentialUncoveredUnits"
        FROM stock closed JOIN products p ON p.id=closed.product_id
        LEFT JOIN LATERAL (SELECT SUM(available) AS qty FROM stock x WHERE x.product_id=closed.product_id AND x.warehouse_id<>:warehouseId) alternate ON true
        LEFT JOIN demand ON demand.product_id=closed.product_id
          WHERE closed.warehouse_id=:warehouseId AND closed.qty>0
        ORDER BY "potentialUncoveredUnits" DESC,"affectedStockValue" DESC LIMIT 500`, {
        replacements: { warehouseId, branchIds }, type: QueryTypes.SELECT
      });
      return { warehouse, affectedSkuCount: Number(items[0]?.totalAffectedSkus ?? 0),
        affectedStockValue: Number(items[0]?.totalAffectedStockValue ?? 0),
        potentiallyUncoveredSkuCount: Number(items[0]?.totalUncoveredSkus ?? 0), items };
    },

    async simulateBranchClosure(branchId, { reroutePct = 0, recipientBranchIds = [] } = {}, branchIds = null) {
      const [branch] = await db.query(`SELECT id,code,name FROM store_branches WHERE id=:branchId AND active=true
        AND (:branchIds::uuid[] IS NULL OR id=ANY(:branchIds::uuid[]))`, { replacements: { branchId, branchIds }, type: QueryTypes.SELECT });
      if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan');
      if (recipientBranchIds.some((id) => Array.isArray(branchIds) && !branchIds.some((allowed) => String(allowed).toLowerCase()===String(id).toLowerCase()))) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Cabang penerima di luar cakupan akses');
      }
      const [impact] = await db.query(`SELECT COALESCE(SUM(s.subtotal-s.discount_amount),0)::numeric(16,2) AS revenue90d,
          COALESCE(SUM(si.cost_price_total),0)::numeric(16,2) AS "costOfGoods90d",
          COUNT(DISTINCT s.id)::integer AS transactions90d
        FROM sales s JOIN inventory_warehouses w ON w.id=s.warehouse_id
        LEFT JOIN (SELECT sale_id,SUM(cost_price*quantity) AS cost_price_total FROM sale_items GROUP BY sale_id) si ON si.sale_id=s.id
        WHERE s.status='done' AND s.created_at>=now()-interval '90 days' AND w.branch_id=:branchId`, {
        replacements: { branchId }, type: QueryTypes.SELECT
      });
      const [stock] = await db.query(`SELECT COALESCE(SUM(ib.on_hand*ib.average_cost),0)::numeric(16,2) AS stockValue
        FROM inventory_balances ib JOIN inventory_locations l ON l.id=ib.location_id JOIN inventory_warehouses w ON w.id=l.warehouse_id
        WHERE w.branch_id=:branchId AND ib.item_type='product'`, { replacements: { branchId }, type: QueryTypes.SELECT });
      const recipients = recipientBranchIds.length ? await db.query(`SELECT b.id,b.code,b.name,
          COUNT(DISTINCT w.id)::integer AS warehouses,COALESCE(SUM(ib.on_hand*ib.average_cost),0)::numeric(16,2) AS availableStockValue
        FROM store_branches b LEFT JOIN inventory_warehouses w ON w.branch_id=b.id AND w.active=true
        LEFT JOIN inventory_locations l ON l.warehouse_id=w.id LEFT JOIN inventory_balances ib ON ib.location_id=l.id AND ib.item_type='product'
        WHERE b.id IN (:recipientBranchIds) AND b.id<>:branchId GROUP BY b.id,b.code,b.name`, {
        replacements: { recipientBranchIds, branchId }, type: QueryTypes.SELECT
      }) : [];
      const revenue90d = Number(impact.revenue90d);
      const reroutedRevenue90d = revenue90d*reroutePct/100;
      return { branch, periodDays: 90, revenue90d, projectedRevenueAtRisk90d: revenue90d-reroutedRevenue90d,
        projectedRevenueRetained90d: reroutedRevenue90d, costOfGoods90d: Number(impact.costOfGoods90d),
        transactions90d: Number(impact.transactions90d), stockValue: Number(stock.stockValue), reroutePct, recipientBranches: recipients };
    }
  };
}

export const businessRiskService = createBusinessRiskService();
