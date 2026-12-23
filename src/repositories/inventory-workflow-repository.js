import { QueryTypes, Op, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { FulfillmentPickupSlot, Sale, FulfillmentOrder, InventoryBalance, InventoryEvent, InventoryLocation, InventoryLot, InventoryMovement, InventoryWarehouse } from '../config/models.js';
/** WHERE clause and replacements shared by the purchase price variance statements. */
function purchaseVarianceFilter({ from, to, vendorId = null, branchIds = null }) {
  const replacements = { from, to };
  let filter = 'r.received_date >= :from AND r.received_date <= :to';
  if (vendorId) { filter += ' AND po.vendor_id = :vendorId'; replacements.vendorId = vendorId; }
  if (branchIds) { filter += ' AND w.branch_id IN (:branchIds)'; replacements.branchIds = branchIds; }
  return { filter, replacements };
}
/**
 * SQL of inventory-workflow-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class InventoryWorkflowRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Inputs of the cycle count risk score of one location; resolves to `[{ stock_value, movement_count, expiry_quantity }]`. */
  async cycleCountRisk(params = {}, transaction = undefined) {
    const [stock, movementCount, expiry] = await Promise.all([
      InventoryBalance.findOne({
        attributes: [[fn('COALESCE', fn('SUM', literal('"InventoryBalance"."on_hand" * "InventoryBalance"."average_cost"')), 0), 'value']],
        where: { locationId: params.locationId }, raw: true, transaction
      }),
      InventoryMovement.count({
        where: { locationId: params.locationId, createdAt: { [Op.gte]: literal("CURRENT_DATE - INTERVAL '90 days'") } }, transaction
      }),
      InventoryLot.findOne({
        attributes: [[fn('COALESCE', fn('SUM', col('on_hand')), 0), 'quantity']],
        where: {
          locationId: params.locationId, onHand: { [Op.gt]: 0 },
          expiryDate: { [Op.ne]: null, [Op.lte]: literal("CURRENT_DATE + INTERVAL '30 days'") }
        },
        raw: true, transaction
      })
    ]);
    return [{ stock_value: stock?.value ?? '0', movement_count: movementCount, expiry_quantity: expiry?.quantity ?? '0' }];
  }
  /** Picked quantity per sale, product and location for the picking list of the given sales. */
  async offset(params = {}, transaction = undefined) {
    const rows = await InventoryMovement.findAll({
      attributes: [
        [col('event.reference'), 'saleId'], 'productId',
        [col('location.code'), 'locationCode'], [col('location.name'), 'locationName'],
        [fn('ABS', fn('SUM', col('InventoryMovement.quantity_delta'))), 'quantity']
      ],
      include: [
        { model: InventoryEvent, as: 'event', attributes: [], required: true, where: { eventType: 'sale', reference: params.saleIds } },
        { model: InventoryLocation, as: 'location', attributes: [], required: true }
      ],
      where: { itemType: 'product', productId: { [Op.ne]: null }, quantityDelta: { [Op.lt]: 0 } },
      group: ['event.reference', 'InventoryMovement.product_id', 'location.code', 'location.name'],
      order: [[col('location.code'), 'ASC'], [col('location.name'), 'ASC'], ['productId', 'ASC']],
      raw: true,
      transaction
    });
    return rows.map((row) => ({ ...row, quantity: Number(row.quantity).toFixed(3) }));
  }
  statementFulfillmentPickupSlots(params = {}, transaction = undefined) {
    return FulfillmentPickupSlot.findAll({ attributes: ['id', 'warehouseId', 'capacity'], where: { id: params.slotId, active: true }, lock: true, raw: true, transaction });
  }
  statementSales(params = {}, transaction = undefined) {
    return Sale.findAll({ attributes: ['warehouseId'], where: { id: params.saleId }, raw: true, transaction });
  }
  /** Fulfillment orders booked on a pickup slot (cancelled ones excluded); resolves to `[{ total }]`. */
  async statementFulfillmentOrders(params = {}, transaction = undefined) {
    const total = await FulfillmentOrder.count({ where: { pickupSlotId: params.slotId, status: { [Op.ne]: 'cancelled' } }, transaction });
    return [{ total }];
  }
  /**
   * Received purchase lines priced differently from their order line, one page. Kept as SQL: it joins eight tables
   * and computes the variance per line. Filters: received date range, optional vendor, optional branch list.
   */
  offsetPurchaseOrderReceipts(params = {}, transaction = undefined) {
    const { filter, replacements } = purchaseVarianceFilter(params);
    return this.db.query(`
          SELECT
            r.id AS "receiptId",
            r.purchase_order_id AS "purchaseOrderId",
            r.received_date AS "receivedDate",
            r.invoice_number AS "invoiceNumber",
            v.id AS "vendorId",
            v.name AS "vendorName",
            rl.id AS "receiptLineId",
            pol.id AS "purchaseOrderLineId",
            COALESCE(p.sku, rm.sku) AS sku,
            COALESCE(p.name, rm.name) AS "itemName",
            rl.quantity::text AS quantity,
            pol.unit_cost::text AS "purchaseOrderUnitCost",
            rl.base_unit_cost::text AS "invoiceUnitCost",
            ((rl.base_unit_cost - pol.unit_cost) * rl.quantity)::numeric(14, 2)::text AS "varianceAmount",
            CASE WHEN pol.unit_cost = 0 THEN NULL
              ELSE (((rl.base_unit_cost - pol.unit_cost) / pol.unit_cost) * 100)::numeric(9, 2)::text
            END AS "variancePercent"
          FROM purchase_order_receipts r
          JOIN purchase_orders po ON po.id = r.purchase_order_id
          JOIN inventory_warehouses w ON w.id = po.warehouse_id
          JOIN vendors v ON v.id = po.vendor_id
          JOIN purchase_order_receipt_lines rl ON rl.receipt_id = r.id
          JOIN purchase_order_lines pol ON pol.id = rl.purchase_order_line_id
          LEFT JOIN products p ON p.id = pol.product_id
          LEFT JOIN raw_materials rm ON rm.id = pol.raw_material_id
          WHERE ${filter}
          ORDER BY r.received_date DESC, r.id, rl.id
          LIMIT :limit OFFSET :offset
        `, { replacements: { ...replacements, limit: params.limit, offset: params.offset }, type: QueryTypes.SELECT, transaction });
  }
  /** Totals over every line matched by the purchase price variance filters. */
  offsetPurchaseOrderReceipts2(params = {}, transaction = undefined) {
    const { filter, replacements } = purchaseVarianceFilter(params);
    return this.db.query(`
          SELECT
            COUNT(*)::integer AS "lineCount",
            COALESCE(SUM(rl.quantity), 0)::text AS "receivedQuantity",
            COALESCE(SUM(rl.quantity * pol.unit_cost), 0)::numeric(16, 2)::text AS "purchaseOrderTotal",
            COALESCE(SUM(rl.quantity * rl.base_unit_cost), 0)::numeric(16, 2)::text AS "invoiceTotal",
            COALESCE(SUM(rl.quantity * (rl.base_unit_cost - pol.unit_cost)), 0)::numeric(16, 2)::text AS "varianceTotal"
          FROM purchase_order_receipts r
          JOIN purchase_orders po ON po.id = r.purchase_order_id
          JOIN inventory_warehouses w ON w.id = po.warehouse_id
          JOIN purchase_order_receipt_lines rl ON rl.receipt_id = r.id
          JOIN purchase_order_lines pol ON pol.id = rl.purchase_order_line_id
          WHERE ${filter}
        `, { replacements, type: QueryTypes.SELECT, transaction });
  }
  /**
   * Lots with stock and available serials that can be held for a recall, one page with the total on every row.
   * Kept as SQL: a UNION of lots and serials ranked with a window count. `search` is an escaped ILIKE pattern.
   */
  nullInventoryLots(params = {}, transaction = undefined) {
    const { search, type = 'all', branchIds = null, limit, offset } = params;
    const bind = { search, limit, offset };
    let filters = '';
    if (branchIds !== null) { filters += ' AND branch_id = ANY(CAST($branchIds AS uuid[]))'; bind.branchIds = branchIds; }
    if (type !== 'all') { filters += ' AND target_type = $type'; bind.type = type; }
    return this.db.query(`WITH targets AS (
           SELECT 'lot'::text AS target_type, l.id AS target_id, l.item_type,
                  COALESCE(p.id, rm.id) AS item_id, COALESCE(p.name, rm.name) AS item_name,
                  COALESCE(p.sku, rm.sku) AS sku, l.lot_number AS identifier,
                  l.expiry_date, l.on_hand AS quantity, l.is_on_hold, l.is_on_hold AS is_directly_held,
                  loc.name AS location_name,
                  w.name AS warehouse_name, l.received_at AS received_at, w.branch_id
           FROM inventory_lots l
           LEFT JOIN products p ON l.product_id = p.id
           LEFT JOIN raw_materials rm ON l.raw_material_id = rm.id
           INNER JOIN inventory_locations loc ON l.location_id = loc.id
           INNER JOIN inventory_warehouses w ON loc.warehouse_id = w.id
           WHERE l.on_hand > 0
           UNION ALL
           SELECT 'serial', s.id, s.item_type, COALESCE(p.id, rm.id), COALESCE(p.name, rm.name),
                  COALESCE(p.sku, rm.sku), s.serial_number, l.expiry_date, 1::numeric,
                  (s.is_on_hold OR COALESCE(l.is_on_hold, false)), s.is_on_hold, loc.name, w.name, l.received_at, w.branch_id
           FROM inventory_serials s
           LEFT JOIN products p ON s.product_id = p.id
           LEFT JOIN raw_materials rm ON s.raw_material_id = rm.id
           LEFT JOIN inventory_lots l ON s.lot_id = l.id
           INNER JOIN inventory_locations loc ON s.location_id = loc.id
           INNER JOIN inventory_warehouses w ON loc.warehouse_id = w.id
           WHERE s.status = 'available'
         )
         SELECT *, COUNT(*) OVER()::integer AS total_count
         FROM targets
         WHERE (item_name ILIKE $search OR sku ILIKE $search OR identifier ILIKE $search)${filters}
         ORDER BY is_on_hold DESC, received_at ASC, item_name, identifier
         LIMIT $limit OFFSET $offset`, { bind, type: QueryTypes.SELECT, transaction });
  }
  /** Where/include of completed sales without a fulfillment order, optionally limited to `branchIds`. */
  unfulfilledSalesQuery(branchIds) {
    return {
      where: { status: 'done', '$fulfillment.id$': null },
      include: [
        { model: FulfillmentOrder, as: 'fulfillment', attributes: [], required: false },
        { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: branchIds ? { branchId: branchIds } : {} }
      ]
    };
  }
  /** Ids of completed sales that have no fulfillment order yet, newest first. */
  eligibleFulfillmentSaleIds({ branchIds = null, limit, offset } = {}, transaction = undefined) {
    return Sale.findAll({
      attributes: ['id'], ...this.unfulfilledSalesQuery(branchIds),
      order: [['createdAt', 'DESC']], limit, offset, subQuery: false, raw: true, transaction
    });
  }
  countEligibleFulfillmentSales({ branchIds = null } = {}, transaction = undefined) {
    return Sale.count({ ...this.unfulfilledSalesQuery(branchIds), transaction });
  }
}
