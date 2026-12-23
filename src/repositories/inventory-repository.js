import { QueryTypes, Op, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryApproval, InventoryBalance, InventoryLocation, InventoryLot, InventorySerial, InventoryStocktake, InventoryWarehouse } from '../config/models.js';
/**
 * SQL of inventory-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class InventoryRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Serial-tracked units of the given products at one location that are available but on hold (serial or lot hold). */
  posAvailability(params = {}, transaction = undefined) {
    return InventorySerial.findAll({
      attributes: ['productId', [fn('COUNT', col('InventorySerial.id')), 'quantity']],
      include: [{ model: InventoryLot, as: 'lot', attributes: [], required: false }],
      where: {
        productId: params.productIds,
        locationId: params.locationId,
        status: 'available',
        [Op.or]: [{ isOnHold: true }, { '$lot.is_on_hold$': true }]
      },
      group: ['InventorySerial.product_id'],
      raw: true,
      transaction
    });
  }
  /**
   * Inventory dashboard counters, limited to `branchIds` (an array) or covering every branch when it is null.
   * Resolves to `[metrics]` like the statement it replaced.
   */
  async getOperationsMetrics(params = {}, transaction = undefined) {
    const branchIds = params.branchIds ?? null;
    const branchScope = branchIds ? { branchId: branchIds } : {};
    /** Include chain location -> warehouse, filtered to the branch scope. */
    const inScope = () => [{
      model: InventoryLocation, as: 'location', attributes: [], required: true,
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: branchScope }]
    }];
    const today = literal('CURRENT_DATE');
    const [pendingApprovals, draftStocktakes, expiredLots, expiringLots, value] = await Promise.all([
      InventoryApproval.count({ where: { status: 'pending', ...branchScope }, transaction }),
      InventoryStocktake.count({ where: { status: 'draft' }, include: inScope(), transaction }),
      InventoryLot.count({ where: { onHand: { [Op.gt]: 0 }, expiryDate: { [Op.lt]: today } }, include: inScope(), transaction }),
      InventoryLot.count({
        where: { onHand: { [Op.gt]: 0 }, expiryDate: { [Op.gte]: today, [Op.lt]: literal("CURRENT_DATE + INTERVAL '30 days'") } },
        include: inScope(),
        transaction
      }),
      InventoryBalance.findOne({
        attributes: [[fn('COALESCE', fn('SUM', literal('"InventoryBalance"."on_hand" * "InventoryBalance"."average_cost"')), 0), 'inventoryValue']],
        include: inScope(),
        raw: true,
        transaction
      })
    ]);
    return [{ pendingApprovals, draftStocktakes, expiredLots, expiringLots, inventoryValue: value?.inventoryValue ?? '0', measuredAt: new Date() }];
  }
  offset(fragments, params = {}, transaction = undefined) {
    return this.db.query(`WITH catalog AS (
         SELECT 'product'::text AS item_type, id AS item_id, sku, name, unit,
                min_stock::numeric AS default_reorder_point
         FROM products WHERE active = true
         UNION ALL
         SELECT 'raw-material'::text AS item_type, id AS item_id, sku, name, unit,
                reorder_level::numeric AS default_reorder_point
         FROM raw_materials WHERE active = true
       ), stock_by_warehouse AS (
         SELECT b.item_type, COALESCE(b.product_id, b.raw_material_id) AS item_id,
                w.id AS warehouse_id,
                SUM(b.on_hand - b.reserved)::numeric AS available
         FROM inventory_balances b
         INNER JOIN inventory_locations l ON l.id = b.location_id AND l.active = true
         INNER JOIN inventory_warehouses w ON w.id = l.warehouse_id AND w.active = true
         WHERE true ${fragments[0]}
         GROUP BY b.item_type, COALESCE(b.product_id, b.raw_material_id), w.id
       ), stock AS (
         SELECT item_type, item_id, SUM(available)::numeric AS available
         FROM stock_by_warehouse
         GROUP BY item_type, item_id
       ), thresholds AS (
         SELECT c.item_type, c.item_id, c.sku, c.name, c.unit,
                COALESCE(s.available, 0)::numeric AS available,
                ${fragments[1]}::numeric AS reorder_point,
                ${fragments[2]}::numeric AS reorder_quantity
         FROM catalog c
         LEFT JOIN stock s ON s.item_type = c.item_type AND s.item_id = c.item_id
         ${fragments[3]}
       )
       SELECT c.item_type AS "itemType", c.item_id AS "itemId", c.sku, c.name, c.unit,
              c.available,
              c.reorder_point AS "reorderPoint",
              GREATEST(c.reorder_quantity - c.available, 0)::numeric AS "suggestedQuantity",
              COUNT(*) OVER()::integer AS "totalCount"
       FROM thresholds c
       WHERE c.reorder_point > 0
         AND c.available <= c.reorder_point
         ${fragments[4]}
       ORDER BY c.sku, c.item_type, c.item_id
       LIMIT :limit OFFSET :offset`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
  reportInventory(fragments, params = {}, transaction = undefined) {
    return this.db.query(`WITH movement_totals AS (
         SELECT m.item_type, m.product_id, m.raw_material_id, m.location_id,
                COALESCE(SUM(m.quantity_delta) FILTER (WHERE e.occurred_at < :start), 0)::numeric AS opening_quantity,
                COALESCE(SUM(m.value_delta) FILTER (WHERE e.occurred_at < :start), 0)::numeric AS opening_value,
                SUM(m.quantity_delta)::numeric AS closing_quantity,
                SUM(m.value_delta)::numeric AS closing_value,
                COALESCE(SUM(-m.value_delta) FILTER (
                  WHERE e.event_type IN ('sale', 'return') AND e.occurred_at >= :start
                ), 0)::numeric AS cost_of_goods_sold,
                MAX(e.occurred_at) AS last_movement_at
         FROM inventory_movements m
         INNER JOIN inventory_events e ON e.id = m.event_id
         INNER JOIN inventory_locations l ON l.id = m.location_id
         INNER JOIN inventory_warehouses w ON w.id = l.warehouse_id
         WHERE e.occurred_at < :endExclusive
           ${fragments[0]}
         GROUP BY m.item_type, m.product_id, m.raw_material_id, m.location_id
       ), lot_balances AS (
         SELECT m.item_type, m.product_id, m.raw_material_id, m.location_id, m.lot_id,
                SUM(m.quantity_delta)::numeric AS quantity
         FROM inventory_movements m
         INNER JOIN inventory_events e ON e.id = m.event_id
         INNER JOIN inventory_locations l ON l.id = m.location_id
         INNER JOIN inventory_warehouses w ON w.id = l.warehouse_id
         WHERE e.occurred_at < :endExclusive
           AND m.lot_id IS NOT NULL
           ${fragments[1]}
         GROUP BY m.item_type, m.product_id, m.raw_material_id, m.location_id, m.lot_id
         HAVING SUM(m.quantity_delta) > 0
       ), lot_aging AS (
         SELECT lb.item_type, lb.product_id, lb.raw_material_id, lb.location_id,
                SUM(lb.quantity) FILTER (WHERE :toDate::date - il.received_at::date BETWEEN 0 AND 30)::numeric AS age_0_30,
                SUM(lb.quantity) FILTER (WHERE :toDate::date - il.received_at::date BETWEEN 31 AND 90)::numeric AS age_31_90,
                SUM(lb.quantity) FILTER (WHERE :toDate::date - il.received_at::date > 90)::numeric AS age_over_90
         FROM lot_balances lb
         INNER JOIN inventory_lots il ON il.id = lb.lot_id
         GROUP BY lb.item_type, lb.product_id, lb.raw_material_id, lb.location_id
       ), inventory_rows AS (
         SELECT mt.item_type AS "itemType",
                COALESCE(mt.product_id, mt.raw_material_id) AS "itemId",
                COALESCE(p.name, rm.name) AS "itemName",
                COALESCE(p.sku, rm.sku) AS sku,
                COALESCE(p.unit, rm.unit) AS unit,
                w.id AS "warehouseId", w.name AS "warehouseName",
                l.id AS "locationId", l.name AS "locationName",
                mt.opening_quantity AS "openingQuantity",
                mt.opening_value AS "openingValue",
                mt.closing_quantity AS "closingQuantity",
                mt.closing_value AS "closingValue",
                mt.cost_of_goods_sold AS "costOfGoodsSold",
                ((mt.opening_value + mt.closing_value) / 2)::numeric AS "averageInventoryValue",
                (mt.last_movement_at::date - :toDate::date) * -1 AS "daysSinceLastMovement",
                mt.last_movement_at AS "lastMovementAt",
                COALESCE(la.age_0_30, 0)::numeric AS "age0To30Quantity",
                COALESCE(la.age_31_90, 0)::numeric AS "age31To90Quantity",
                COALESCE(la.age_over_90, 0)::numeric AS "ageOver90Quantity",
                GREATEST(mt.closing_quantity - COALESCE(la.age_0_30, 0) -
                  COALESCE(la.age_31_90, 0) - COALESCE(la.age_over_90, 0), 0)::numeric AS "untrackedAgeQuantity",
                (mt.closing_quantity > 0 AND mt.last_movement_at < (:toDate::date - :deadStockDays)) AS "isDeadStock"
         FROM movement_totals mt
         INNER JOIN inventory_locations l ON l.id = mt.location_id
         INNER JOIN inventory_warehouses w ON w.id = l.warehouse_id
         LEFT JOIN products p ON mt.item_type = 'product' AND p.id = mt.product_id
         LEFT JOIN raw_materials rm ON mt.item_type = 'raw-material' AND rm.id = mt.raw_material_id
         LEFT JOIN lot_aging la
           ON la.item_type = mt.item_type
          AND la.product_id IS NOT DISTINCT FROM mt.product_id
          AND la.raw_material_id IS NOT DISTINCT FROM mt.raw_material_id
          AND la.location_id = mt.location_id
         WHERE mt.closing_quantity <> 0
           ${fragments[2]}
       ), filtered AS (
         SELECT *, CASE WHEN "averageInventoryValue" > 0
           THEN "costOfGoodsSold" / "averageInventoryValue" ELSE 0 END AS "turnoverRatio"
         FROM inventory_rows
       ), totals AS (
         SELECT COUNT(*)::integer AS "totalItems",
                COALESCE(SUM("closingValue"), 0)::numeric AS "totalValue",
                COALESCE(SUM("costOfGoodsSold"), 0)::numeric AS "totalCostOfGoodsSold",
                COALESCE(SUM("averageInventoryValue"), 0)::numeric AS "summaryAverageInventoryValue",
                COALESCE(SUM("closingValue") FILTER (WHERE "isDeadStock"), 0)::numeric AS "deadStockValue",
                COUNT(*) FILTER (WHERE "isDeadStock")::integer AS "deadStockItems"
         FROM filtered
       ), page_rows AS (
         SELECT * FROM filtered
         ORDER BY "itemName", sku, "warehouseName", "locationName"
         LIMIT :limit OFFSET :offset
       )
       SELECT totals.*, page_rows.*
       FROM totals
       LEFT JOIN page_rows ON true
       ORDER BY page_rows."itemName", page_rows.sku, page_rows."warehouseName", page_rows."locationName"`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
}
