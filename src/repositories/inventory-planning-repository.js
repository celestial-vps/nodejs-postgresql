import { QueryTypes, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryBalance, InventoryLocation, PurchaseOrder, PurchaseOrderLine } from '../config/models.js';
import { decimalSubtract, sumDecimals } from './model-rows.js';
/**
 * SQL of inventory-planning-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class InventoryPlanningRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Available quantity (on hand minus reserved) per warehouse and item, for the given warehouses. */
  async createDraftPurchaseOrdersFromForecastInventoryBalances(params = {}, transaction = undefined) {
    const rows = await InventoryBalance.findAll({
      attributes: [
        [col('location.warehouse_id'), 'warehouseId'], 'itemType', 'productId', 'rawMaterialId',
        [fn('SUM', col('InventoryBalance.on_hand')), 'onHand'], [fn('SUM', col('InventoryBalance.reserved')), 'reserved']
      ],
      include: [{ model: InventoryLocation, as: 'location', attributes: [], required: true, where: { warehouseId: params.warehouseIds } }],
      group: ['location.warehouse_id', 'InventoryBalance.item_type', 'InventoryBalance.product_id', 'InventoryBalance.raw_material_id'],
      raw: true,
      transaction
    });
    return rows.map((row) => ({
      warehouseId: row.warehouseId, itemType: row.itemType, itemId: row.productId ?? row.rawMaterialId,
      available: decimalSubtract(row.onHand, row.reserved)
    }));
  }
  createDraftPurchaseOrdersFromForecastInventoryMovements(params = {}, transaction = undefined) {
    return this.db.query(`SELECT l.warehouse_id AS "warehouseId", m.item_type AS "itemType",
                  COALESCE(m.product_id, m.raw_material_id) AS "itemId",
                  SUM(-m.quantity_delta)::numeric::text AS "soldQuantity"
           FROM inventory_movements m JOIN inventory_events e ON e.id = m.event_id AND e.event_type = 'sale'
           JOIN sales s ON s.id::text = e.reference AND s.status = 'done'
           JOIN inventory_locations l ON l.id = m.location_id
           WHERE l.warehouse_id IN (:warehouseIds)
             AND e.occurred_at >= CURRENT_DATE - INTERVAL '90 days'
             AND e.occurred_at < CURRENT_DATE + INTERVAL '1 day'
           GROUP BY l.warehouse_id, m.item_type, m.product_id, m.raw_material_id`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  /** Quantity still to be received (never negative per line) on open purchase orders, per warehouse and item. */
  async createDraftPurchaseOrdersFromForecast(params = {}, transaction = undefined) {
    const lines = await PurchaseOrderLine.findAll({
      attributes: ['itemType', 'productId', 'rawMaterialId', 'orderedQuantity', 'receivedQuantity', [col('purchaseOrder.warehouse_id'), 'warehouseId']],
      include: [{
        model: PurchaseOrder, as: 'purchaseOrder', attributes: [], required: true,
        where: { warehouseId: params.warehouseIds, status: ['draft', 'ordered', 'partially_received'] }
      }],
      raw: true,
      transaction
    });
    const groups = new Map();
    for (const line of lines) {
      const itemId = line.productId ?? line.rawMaterialId;
      const key = `${line.warehouseId}|${line.itemType}|${itemId}`;
      const open = decimalSubtract(line.orderedQuantity, line.receivedQuantity);
      const group = groups.get(key) ?? { warehouseId: line.warehouseId, itemType: line.itemType, itemId, parts: [] };
      group.parts.push(open.startsWith('-') ? '0' : open);
      groups.set(key, group);
    }
    return [...groups.values()].map(({ parts, ...group }) => ({ ...group, incoming: sumDecimals(parts, 3) }));
  }
  statement(params = {}, transaction = undefined) {
    return this.db.query(`WITH balances AS (
          SELECT b.item_type,b.product_id,b.raw_material_id,b.location_id,b.on_hand,b.average_cost,b.updated_at,
            COALESCE(p.sku,rm.sku) AS sku,COALESCE(p.name,rm.name) AS item_name,
            loc.code AS location_code,loc.name AS location_name,w.id AS warehouse_id,w.name AS warehouse_name,w.branch_id
          FROM inventory_balances b JOIN inventory_locations loc ON loc.id=b.location_id
          JOIN inventory_warehouses w ON w.id=loc.warehouse_id
          LEFT JOIN products p ON p.id=b.product_id LEFT JOIN raw_materials rm ON rm.id=b.raw_material_id
          WHERE b.on_hand>0 AND (CAST($branchIds AS uuid[]) IS NULL OR w.branch_id=ANY(CAST($branchIds AS uuid[])))
            AND (CAST($warehouseId AS uuid) IS NULL OR w.id=CAST($warehouseId AS uuid))
            AND ($search='' OR COALESCE(p.sku,rm.sku) ILIKE $term OR COALESCE(p.name,rm.name) ILIKE $term)
        ), lot_totals AS (
          SELECT item_type,product_id,raw_material_id,location_id,SUM(on_hand) AS lot_quantity
          FROM inventory_lots WHERE on_hand>0 GROUP BY item_type,product_id,raw_material_id,location_id
        ), lot_rows AS (
          SELECT b.item_type,b.product_id,b.raw_material_id,b.location_id,b.sku,b.item_name,b.location_code,b.location_name,
            b.warehouse_id,b.warehouse_name,
            l.on_hand * LEAST(1,b.on_hand/NULLIF(t.lot_quantity,0)) AS quantity,
            l.unit_cost AS unit_cost,GREATEST(0,current_date-l.received_at::date)::integer AS age_days
          FROM inventory_lots l JOIN balances b ON b.item_type=l.item_type AND b.location_id=l.location_id
            AND b.product_id IS NOT DISTINCT FROM l.product_id AND b.raw_material_id IS NOT DISTINCT FROM l.raw_material_id
          JOIN lot_totals t ON t.item_type=l.item_type AND t.location_id=l.location_id
            AND t.product_id IS NOT DISTINCT FROM l.product_id AND t.raw_material_id IS NOT DISTINCT FROM l.raw_material_id
          WHERE l.on_hand>0
        ), residual_rows AS (
          SELECT b.item_type,b.product_id,b.raw_material_id,b.location_id,b.sku,b.item_name,b.location_code,b.location_name,
            b.warehouse_id,b.warehouse_name,GREATEST(0,b.on_hand-COALESCE(t.lot_quantity,0)) AS quantity,
            b.average_cost AS unit_cost,GREATEST(0,current_date-b.updated_at::date)::integer AS age_days
          FROM balances b LEFT JOIN lot_totals t ON t.item_type=b.item_type AND t.location_id=b.location_id
            AND t.product_id IS NOT DISTINCT FROM b.product_id AND t.raw_material_id IS NOT DISTINCT FROM b.raw_material_id
          WHERE b.on_hand>COALESCE(t.lot_quantity,0)
        ), all_rows AS (
          SELECT * FROM lot_rows UNION ALL SELECT * FROM residual_rows
        ), aged AS (
          SELECT *,CASE WHEN age_days<=30 THEN '0-30' WHEN age_days<=60 THEN '31-60'
            WHEN age_days<=90 THEN '61-90' ELSE '90+' END AS age_bucket FROM all_rows WHERE quantity>0
        ) SELECT item_type AS "itemType",COALESCE(product_id,raw_material_id) AS "itemId",sku,
          item_name AS "itemName",warehouse_id AS "warehouseId",warehouse_name AS "warehouseName",
          location_id AS "locationId",location_code AS "locationCode",location_name AS "locationName",
          age_bucket AS "ageBucket",SUM(quantity)::numeric(14,3) AS quantity,
          SUM(quantity*unit_cost)::numeric(16,2) AS "inventoryValue",MIN(age_days)::integer AS "youngestDays",
          MAX(age_days)::integer AS "oldestDays"
          FROM aged GROUP BY item_type,product_id,raw_material_id,sku,item_name,warehouse_id,warehouse_name,
            location_id,location_code,location_name,age_bucket
          ORDER BY MAX(age_days) DESC,item_name,location_name LIMIT 1000`, { bind: params, type: QueryTypes.SELECT, transaction });
  }
  capacityReport(params = {}, transaction = undefined) {
    const branchFilter = params.branchIds ? 'AND w.branch_id IN (:branchIds)' : '';
    return this.db.query(`
        WITH location_usage AS (
          SELECT location_id, COALESCE(SUM(on_hand), 0)::numeric AS used_quantity
          FROM inventory_balances
          GROUP BY location_id
        ), capacity_rows AS (
          SELECT 'warehouse'::text AS scope, w.id AS resource_id, w.code, w.name,
                 w.id AS warehouse_id, w.branch_id, w.capacity_quantity,
                 w.capacity_alert_threshold,
                 COALESCE(SUM(lu.used_quantity), 0)::numeric AS used_quantity
          FROM inventory_warehouses w
          LEFT JOIN inventory_locations l ON l.warehouse_id = w.id AND l.active = true
          LEFT JOIN location_usage lu ON lu.location_id = l.id
          WHERE w.active = true AND (:warehouseId IS NULL OR w.id = :warehouseId)
            ${branchFilter}
          GROUP BY w.id
          UNION ALL
          SELECT 'bin'::text, l.id, l.code, l.name, l.warehouse_id, w.branch_id,
                 l.capacity_quantity, l.capacity_alert_threshold,
                 COALESCE(lu.used_quantity, 0)::numeric
          FROM inventory_locations l
          JOIN inventory_warehouses w ON w.id = l.warehouse_id AND w.active = true
          LEFT JOIN location_usage lu ON lu.location_id = l.id
          WHERE l.active = true AND l.location_type = 'bin'
            AND (:warehouseId IS NULL OR w.id = :warehouseId)
            ${branchFilter}
        ), calculated AS (
          SELECT scope, resource_id, code, name, warehouse_id AS "warehouseId",
                 branch_id AS "branchId", capacity_quantity::text AS "capacityQuantity",
                 used_quantity::text AS "usedQuantity",
                 CASE WHEN capacity_quantity IS NULL THEN NULL
                   ELSE ROUND(used_quantity / capacity_quantity * 100, 2)::text
                 END AS "utilizationPercent",
                 capacity_alert_threshold::text AS "alertThresholdPercent",
                 (capacity_quantity IS NOT NULL AND used_quantity >= capacity_quantity)::boolean AS "overCapacity",
                 (capacity_quantity IS NOT NULL AND
                   used_quantity >= capacity_quantity * capacity_alert_threshold / 100)::boolean AS "alert"
          FROM capacity_rows
        )
        SELECT calculated.*, COUNT(*) OVER()::integer AS total
        FROM calculated
        ORDER BY alert DESC, scope, name, code
        LIMIT :limit OFFSET :offset
      `, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  branchReplenishmentRecommendations(params = {}, transaction = undefined) {
    const branchFilter = params.branchIds ? 'AND "sourceBranchId" IN (:branchIds) AND "destinationBranchId" IN (:branchIds)' : '';
    return this.db.query(`
        WITH stock AS (
          SELECT l.warehouse_id, b.item_type, b.product_id, b.raw_material_id,
                 COALESCE(SUM(b.on_hand - b.reserved), 0)::numeric AS available
          FROM inventory_balances b
          JOIN inventory_locations l ON l.id = b.location_id AND l.active = true
          JOIN inventory_warehouses w ON w.id = l.warehouse_id AND w.active = true
          GROUP BY l.warehouse_id, b.item_type, b.product_id, b.raw_material_id
        ), settings AS (
          SELECT s.warehouse_id, s.item_type, s.product_id, s.raw_material_id,
                 s.reorder_point, s.reorder_quantity,
                 COALESCE(st.available, 0)::numeric AS available
          FROM inventory_reorder_settings s
          JOIN inventory_warehouses w ON w.id = s.warehouse_id AND w.active = true
          LEFT JOIN stock st ON st.warehouse_id = s.warehouse_id
            AND st.item_type = s.item_type
            AND st.product_id IS NOT DISTINCT FROM s.product_id
            AND st.raw_material_id IS NOT DISTINCT FROM s.raw_material_id
        ), candidates AS (
          SELECT sw.branch_id AS "sourceBranchId", sb.code AS "sourceBranchCode",
                 sb.name AS "sourceBranchName", source.warehouse_id AS "sourceWarehouseId",
                 sw.code AS "sourceWarehouseCode", sw.name AS "sourceWarehouseName",
                 dw.branch_id AS "destinationBranchId", db.code AS "destinationBranchCode",
                 db.name AS "destinationBranchName", destination.warehouse_id AS "destinationWarehouseId",
                 dw.code AS "destinationWarehouseCode", dw.name AS "destinationWarehouseName",
                 source.item_type AS "itemType",
                 COALESCE(source.product_id, source.raw_material_id) AS "itemId",
                 COALESCE(p.sku, rm.sku) AS sku, COALESCE(p.name, rm.name) AS "itemName",
                 COALESCE(p.unit, rm.unit) AS unit,
                 source.available::text AS "sourceAvailable",
                 destination.available::text AS "destinationAvailable",
                 GREATEST(destination.reorder_point - destination.available, 0)::text AS "destinationShortage",
                 LEAST(
                   GREATEST(source.available - source.reorder_point, 0),
                   GREATEST(destination.reorder_quantity,
                     destination.reorder_point - destination.available)
                 )::text AS "recommendedQuantity"
          FROM settings source
          JOIN inventory_warehouses sw ON sw.id = source.warehouse_id
          JOIN store_branches sb ON sb.id = sw.branch_id AND sb.active = true
          JOIN settings destination
            ON destination.item_type = source.item_type
            AND destination.product_id IS NOT DISTINCT FROM source.product_id
            AND destination.raw_material_id IS NOT DISTINCT FROM source.raw_material_id
            AND destination.warehouse_id <> source.warehouse_id
          JOIN inventory_warehouses dw ON dw.id = destination.warehouse_id
          JOIN store_branches db ON db.id = dw.branch_id AND db.active = true
          LEFT JOIN products p ON source.item_type = 'product' AND p.id = source.product_id AND p.active = true
          LEFT JOIN raw_materials rm ON source.item_type = 'raw-material' AND rm.id = source.raw_material_id AND rm.active = true
          WHERE sw.branch_id <> dw.branch_id
            AND source.available > source.reorder_point
            AND destination.available < destination.reorder_point
        ), filtered AS (
          SELECT * FROM candidates
          WHERE "recommendedQuantity"::numeric > :minimumQuantity
            ${branchFilter}
        )
        SELECT filtered.*, COUNT(*) OVER()::integer AS total
        FROM filtered
        ORDER BY "recommendedQuantity"::numeric DESC, "destinationBranchName", sku
        LIMIT :limit OFFSET :offset
      `, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  forecastWithFilters(fragments, params = {}, transaction = undefined) {
    return this.db.query(`WITH stock AS (
           SELECT b.item_type, b.product_id, b.raw_material_id, l.warehouse_id,
                  SUM(b.on_hand)::numeric AS on_hand,
                  SUM(b.reserved)::numeric AS reserved
           FROM inventory_balances b
           JOIN inventory_locations l ON l.id = b.location_id
           JOIN inventory_warehouses w ON w.id = l.warehouse_id
           WHERE w.active = true ${fragments[0]}
           GROUP BY b.item_type, b.product_id, b.raw_material_id, l.warehouse_id
         ), demand AS (
           SELECT m.item_type, m.product_id, m.raw_material_id, l.warehouse_id,
                  SUM(-m.quantity_delta)::numeric AS sold_quantity
           FROM inventory_movements m
           JOIN inventory_events e ON e.id = m.event_id AND e.event_type = 'sale'
           JOIN sales s ON s.id::text = e.reference AND s.status = 'done'
           JOIN inventory_locations l ON l.id = m.location_id
           JOIN inventory_warehouses w ON w.id = l.warehouse_id
           WHERE e.occurred_at >= CURRENT_DATE - (:periodDays * INTERVAL '1 day')
             AND e.occurred_at < CURRENT_DATE + INTERVAL '1 day'
             AND w.active = true ${fragments[1]}
           GROUP BY m.item_type, m.product_id, m.raw_material_id, l.warehouse_id
         ), item_rows AS (
           SELECT s.item_type AS \"itemType\",
                  COALESCE(s.product_id, s.raw_material_id) AS \"itemId\",
                  COALESCE(p.name, rm.name) AS item_name,
                  COALESCE(p.sku, rm.sku) AS sku,
                  COALESCE(p.unit, rm.unit) AS unit,
                  COALESCE(p.cost_price, rm.unit_cost, 0)::numeric AS \"unitCost\",
                  w.id AS \"warehouseId\", w.name AS \"warehouseName\",
                  s.on_hand AS \"onHand\", s.reserved,
                  (s.on_hand - s.reserved)::numeric AS available,
                  COALESCE(d.sold_quantity, 0)::numeric AS \"soldQuantity\",
                  (COALESCE(d.sold_quantity, 0) / :periodDays)::numeric AS \"averageDailyDemand\",
                  ((COALESCE(d.sold_quantity, 0) / :periodDays) * (:leadTimeDays + :safetyDays))::numeric AS \"targetStock\",
                  GREATEST(((COALESCE(d.sold_quantity, 0) / :periodDays) * (:leadTimeDays + :safetyDays))
                    - (s.on_hand - s.reserved), 0)::numeric AS \"suggestedQuantity\"
           FROM stock s
           JOIN inventory_warehouses w ON w.id = s.warehouse_id
           LEFT JOIN demand d ON d.item_type = s.item_type
             AND d.product_id IS NOT DISTINCT FROM s.product_id
             AND d.raw_material_id IS NOT DISTINCT FROM s.raw_material_id
             AND d.warehouse_id = s.warehouse_id
           LEFT JOIN products p ON s.item_type = 'product' AND p.id = s.product_id
           LEFT JOIN raw_materials rm ON s.item_type = 'raw-material' AND rm.id = s.raw_material_id
           WHERE (p.active = true OR rm.active = true)
         ), filtered AS (
           SELECT * FROM item_rows WHERE true ${fragments[2]}
         ), totals AS (
           SELECT COUNT(*)::integer AS total FROM filtered
         ), page_rows AS (
           SELECT * FROM filtered ORDER BY \"warehouseName\", item_name, sku
           LIMIT :limit OFFSET :offset
         )
         SELECT totals.total, page_rows.*
         FROM totals LEFT JOIN page_rows ON true
         ORDER BY page_rows.\"warehouseName\", page_rows.item_name, page_rows.sku`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  supplierScorecardsWithFilters(fragments, params = {}, transaction = undefined) {
    return this.db.query(`WITH order_lines AS (
           SELECT po.id, po.vendor_id, po.order_date, po.expected_date, po.status,
                  COALESCE(SUM(pol.ordered_quantity), 0)::numeric AS ordered_quantity,
                  COALESCE(SUM(pol.received_quantity), 0)::numeric AS received_quantity
           FROM purchase_orders po
           LEFT JOIN purchase_order_lines pol ON pol.purchase_order_id = po.id
           JOIN inventory_warehouses iw ON iw.id = po.warehouse_id
           WHERE po.order_date >= CURRENT_DATE - ($days * INTERVAL '1 day')
             AND (CAST($branchIds AS uuid[]) IS NULL OR iw.branch_id = ANY(CAST($branchIds AS uuid[])))
           GROUP BY po.id
         ), receipt_dates AS (
           SELECT r.purchase_order_id, MAX(r.received_date) AS last_received_date
           FROM purchase_order_receipts r
           GROUP BY r.purchase_order_id
         ), return_metrics AS (
           SELECT sr.vendor_id, COALESCE(SUM(srl.quantity), 0)::numeric AS return_quantity,
                  COUNT(DISTINCT sr.id)::integer AS return_count
           FROM supplier_returns sr
           JOIN supplier_return_lines srl ON srl.supplier_return_id = sr.id
           WHERE sr.created_at >= CURRENT_DATE - ($days * INTERVAL '1 day')
             AND sr.status IN ('accepted', 'credited')
             AND (CAST($branchIds AS uuid[]) IS NULL OR sr.branch_id = ANY(CAST($branchIds AS uuid[])))
           GROUP BY sr.vendor_id
         ), supplier_orders AS (
           SELECT ol.vendor_id,
                  COUNT(*) FILTER (WHERE ol.status IN ('ordered', 'partially_received', 'received'))::integer AS order_count,
                  COALESCE(SUM(ol.ordered_quantity) FILTER (
                    WHERE ol.status IN ('ordered', 'partially_received', 'received')
                  ), 0)::numeric AS ordered_quantity,
                  COALESCE(SUM(ol.received_quantity) FILTER (
                    WHERE ol.status IN ('ordered', 'partially_received', 'received')
                  ), 0)::numeric AS received_quantity,
                  COUNT(*) FILTER (
                    WHERE ol.status = 'received' AND ol.expected_date IS NOT NULL
                      AND rd.last_received_date <= ol.expected_date
                  )::integer AS on_time_orders,
                  COUNT(*) FILTER (
                    WHERE ol.status = 'received' AND ol.expected_date IS NOT NULL
                  )::integer AS scheduled_received_orders,
                  AVG(rd.last_received_date - ol.order_date)
                    FILTER (WHERE ol.status = 'received' AND rd.last_received_date IS NOT NULL) AS average_lead_days
           FROM order_lines ol
           LEFT JOIN receipt_dates rd ON rd.purchase_order_id = ol.id
           GROUP BY ol.vendor_id
         ), score_rows AS (
           SELECT v.id AS \"vendorId\", v.name AS \"vendorName\",
                  COALESCE(so.order_count, 0)::integer AS \"orderCount\",
                  COALESCE(so.ordered_quantity, 0)::numeric AS \"orderedQuantity\",
                  COALESCE(so.received_quantity, 0)::numeric AS \"receivedQuantity\",
                  CASE WHEN COALESCE(so.ordered_quantity, 0) > 0
                    THEN LEAST(100, so.received_quantity / so.ordered_quantity * 100) ELSE 0 END::numeric AS \"fulfillmentRate\",
                  CASE WHEN COALESCE(so.scheduled_received_orders, 0) > 0
                    THEN so.on_time_orders::numeric / so.scheduled_received_orders * 100 ELSE 0 END::numeric AS \"onTimeRate\",
                  COALESCE(so.average_lead_days, 0)::numeric AS \"averageLeadDays\",
                  COALESCE(sr.return_count, 0)::integer AS \"returnCount\",
                  COALESCE(sr.return_quantity, 0)::numeric AS \"returnQuantity\",
                  CASE WHEN COALESCE(so.received_quantity, 0) > 0
                    THEN LEAST(100, COALESCE(sr.return_quantity, 0) / so.received_quantity * 100) ELSE 0 END::numeric AS \"returnRate\"
           FROM vendors v
           LEFT JOIN supplier_orders so ON so.vendor_id = v.id
           LEFT JOIN return_metrics sr ON sr.vendor_id = v.id
           WHERE v.active = true ${fragments[0]}
         ), filtered AS (
           SELECT *, CASE WHEN \"orderCount\" > 0 THEN (
             (\"fulfillmentRate\" * 0.4) +
             (\"onTimeRate\" * 0.4) +
             ((100 - LEAST(\"returnRate\", 100)) * 0.2)
           )::numeric ELSE 0::numeric END AS score
           FROM score_rows
         ), totals AS (SELECT COUNT(*)::integer AS total FROM filtered),
         page_rows AS (
           SELECT * FROM filtered ORDER BY score DESC, \"vendorName\"
           LIMIT $limit OFFSET $offset
         )
         SELECT totals.total, page_rows.* FROM totals
         LEFT JOIN page_rows ON true ORDER BY page_rows.score DESC, page_rows.\"vendorName\"`, { bind: params, type: QueryTypes.SELECT, transaction });
  }
  auditReportWithFilters(fragments, params = {}, transaction = undefined) {
    return this.db.query(`WITH audit_rows AS (
           SELECT e.id AS \"eventId\", e.event_type AS \"eventType\", e.reference,
                  e.occurred_at AS \"occurredAt\", e.notes,
                  m.item_type AS \"itemType\", COALESCE(m.product_id, m.raw_material_id) AS \"itemId\",
                  COALESCE(p.name, rm.name) AS \"itemName\", COALESCE(p.sku, rm.sku) AS sku,
                  l.id AS \"locationId\", l.code AS \"locationCode\", l.name AS \"locationName\",
                  w.name AS \"warehouseName\", m.quantity_delta AS \"quantityDelta\",
                  m.unit_cost AS \"unitCost\", m.value_delta AS \"valueDelta\",
                  u.name AS \"actorName\"
           FROM inventory_events e
           JOIN inventory_movements m ON m.event_id = e.id
           JOIN inventory_locations l ON l.id = m.location_id
           JOIN inventory_warehouses w ON w.id = l.warehouse_id
           LEFT JOIN products p ON m.item_type = 'product' AND p.id = m.product_id
           LEFT JOIN raw_materials rm ON m.item_type = 'raw-material' AND rm.id = m.raw_material_id
           LEFT JOIN users u ON u.id = e.actor_id
           WHERE e.occurred_at >= CAST($fromDate AS date)
             AND e.occurred_at < (CAST($toDate AS date) + INTERVAL '1 day')
             AND e.event_type IN ('adjustment', 'stocktake', 'writeoff', 'transfer', 'receipt')
             AND (CAST($branchIds AS uuid[]) IS NULL OR w.branch_id = ANY(CAST($branchIds AS uuid[])))
             ${fragments[0]} ${fragments[1]}
         ), totals AS (
           SELECT COUNT(*)::integer AS total,
                  COUNT(DISTINCT \"eventId\")::integer AS \"eventCount\",
                  COALESCE(SUM(ABS(\"quantityDelta\")), 0)::numeric AS \"absoluteQuantityDelta\",
                  COALESCE(SUM(ABS(\"valueDelta\")), 0)::numeric AS \"absoluteValueDelta\",
                  COUNT(*) FILTER (WHERE \"eventType\" = 'stocktake')::integer AS \"stocktakeLineCount\",
                  COUNT(*) FILTER (WHERE \"eventType\" = 'writeoff')::integer AS \"writeoffLineCount\"
           FROM audit_rows
         ), page_rows AS (
           SELECT * FROM audit_rows ORDER BY \"occurredAt\" DESC, \"eventId\", \"itemName\"
           LIMIT $limit OFFSET $offset
         )
         SELECT totals.*, page_rows.* FROM totals
         LEFT JOIN page_rows ON true
         ORDER BY page_rows.\"occurredAt\" DESC, page_rows.\"eventId\", page_rows.\"itemName\"`, { bind: params, type: QueryTypes.SELECT, transaction });
  }
  /** Demand forecast page: builds the warehouse, branch and search filters from `params` (see forecastWithFilters). */
  forecast(params = {}, transaction = undefined) {
    const warehouseFilter = `${params.warehouseId ? 'AND w.id = :warehouseId' : ''}${params.branchIds ? ' AND w.branch_id IN (:branchIds)' : ''}`;
    const searchFilter = params.search ? 'AND (item_name ILIKE :search OR sku ILIKE :search)' : '';
    return this.forecastWithFilters([warehouseFilter, warehouseFilter, searchFilter], params, transaction);
  }
  /** Supplier scorecard page, optionally filtered by an escaped vendor-name pattern `params.search`. */
  supplierScorecards(params = {}, transaction = undefined) {
    return this.supplierScorecardsWithFilters([params.search ? 'AND v.name ILIKE $search' : ''], params, transaction);
  }
  /** Inventory audit trail page, optionally filtered by event type and an escaped item name/SKU pattern. */
  auditReport(params = {}, transaction = undefined) {
    const eventFilter = params.eventType ? 'AND e.event_type = $eventType' : '';
    const searchFilter = params.search ? 'AND (COALESCE(p.name, rm.name) ILIKE $search OR COALESCE(p.sku, rm.sku) ILIKE $search)' : '';
    return this.auditReportWithFilters([eventFilter, searchFilter], params, transaction);
  }
}
