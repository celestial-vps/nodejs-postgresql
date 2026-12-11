import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import {
  InventoryBalance,
  InventoryLot,
  InventoryLocation,
  InventoryPutawayTask,
  InventoryReservation,
  InventoryReorderSetting,
  InventorySerial,
  InventoryWarehouse,
  Product,
  RawMaterial,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { inventoryService } from './inventory-service.js';

const itemKey = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryPlanningService({
  db = sequelize,
  inventory = inventoryService,
  models = {
    InventoryBalance,
    InventoryLot,
    InventoryLot,
    InventoryLocation,
    InventoryPutawayTask,
    InventoryReservation,
    InventoryReorderSetting,
    InventorySerial,
    InventoryWarehouse,
    Product,
    RawMaterial,
    Vendor
  },
  idGenerator = randomUUID,
  reservationTtlHours = config.inventoryReservationMaintenance.ttlHours,
  clock = () => new Date()
} = {}) {
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function getLocationInScope(locationId, branchIds, transaction) {
    const location = await models.InventoryLocation.findByPk(locationId, {
      include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction
    });
    if (!location?.active || !location.warehouse?.active) throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan');
    assertBranchAccess(location.warehouse.branchId, branchIds);
    return location;
  }

  async function locationIdsInScope(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const rows = await models.InventoryLocation.findAll({
      attributes: ['id'],
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
        where: { branchId: { [Op.in]: branchIds } } }]
    });
    return rows.map(({ id }) => id);
  }

  const reservationIncludes = [
    { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    {
      model: models.InventoryLocation,
      as: 'location',
      attributes: ['id', 'code', 'name', 'warehouseId'],
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }]
    }
  ];

  const putawayIncludes = [
    { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.InventoryLocation, as: 'sourceLocation', attributes: ['id', 'code', 'name'] },
    { model: models.InventoryLocation, as: 'binLocation', attributes: ['id', 'code', 'name'] }
  ];

  async function getBalance(itemType, itemId, locationId, transaction, lock = false) {
    const key = itemKey(itemType, itemId);
    const [balance] = await models.InventoryBalance.findOrCreate({
      where: { ...key, locationId },
      defaults: { ...key, locationId, onHand: '0', reserved: '0', averageCost: '0' },
      transaction
    });
    if (lock) await balance.reload({ transaction, lock: transaction.LOCK.UPDATE });
    return balance;
  }

  async function transitionReservation(reservation, status, transaction) {
    if (!['reserved', 'backordered'].includes(reservation.status)) {
      throw new AppError(409, 'RESERVATION_INVALID_STATE', 'Reservasi checkout atau terpenuhi tidak dapat dilepas');
    }
    if (reservation.status === 'reserved') {
      const itemId = reservation.productId ?? reservation.rawMaterialId;
      const balance = await getBalance(reservation.itemType, itemId, reservation.locationId, transaction, true);
      const reserved = Number(balance.reserved) - Number(reservation.quantity);
      if (reserved < 0) throw new AppError(409, 'RESERVATION_BALANCE_MISMATCH', 'Saldo reservasi inventory tidak konsisten');
      await balance.update({ reserved: reserved.toFixed(3) }, { transaction });
      for (const serialNumber of reservation.serialNumbers ?? []) {
        const serial = await models.InventorySerial.findOne({
          where: {
            ...itemKey(reservation.itemType, itemId),
            locationId: reservation.locationId,
            serialNumber,
            status: 'reserved'
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!serial) throw new AppError(409, 'RESERVATION_SERIAL_MISMATCH', 'Nomor seri reservasi tidak konsisten');
        await serial.update({ status: 'available' }, { transaction });
      }
    }
    const transitionedAt = clock();
    await reservation.update({
      status,
      ...(status === 'expired' ? { expiredAt: transitionedAt } : { releasedAt: transitionedAt })
    }, { transaction });
    return reservation;
  }

  return {
    async forecast({ page = 1, limit = 20, search = '', warehouseId, periodDays = 90, leadTimeDays = 14, safetyDays = 7 }, branchIds = null) {
      if (warehouseId && Array.isArray(branchIds)) {
        const warehouse = await models.InventoryWarehouse.findByPk(warehouseId);
        if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
        assertBranchAccess(warehouse.branchId, branchIds);
      }
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], assumptions: { periodDays, leadTimeDays, safetyDays }, pagination: { page, limit, total: 0 } };
      const warehouseFilter = `${warehouseId ? 'AND w.id = :warehouseId' : ''}${Array.isArray(branchIds) ? ' AND w.branch_id IN (:branchIds)' : ''}`;
      const searchFilter = search
        ? 'AND (item_name ILIKE :search OR sku ILIKE :search)'
        : '';
      const rows = await db.query(
        `WITH stock AS (
           SELECT b.item_type, b.product_id, b.raw_material_id, l.warehouse_id,
                  SUM(b.on_hand)::numeric AS on_hand,
                  SUM(b.reserved)::numeric AS reserved
           FROM inventory_balances b
           JOIN inventory_locations l ON l.id = b.location_id
           JOIN inventory_warehouses w ON w.id = l.warehouse_id
           WHERE w.active = true ${warehouseFilter}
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
             AND w.active = true ${warehouseFilter}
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
           SELECT * FROM item_rows WHERE true ${searchFilter}
         ), totals AS (
           SELECT COUNT(*)::integer AS total FROM filtered
         ), page_rows AS (
           SELECT * FROM filtered ORDER BY \"warehouseName\", item_name, sku
           LIMIT :limit OFFSET :offset
         )
         SELECT totals.total, page_rows.*
         FROM totals LEFT JOIN page_rows ON true
         ORDER BY page_rows.\"warehouseName\", page_rows.item_name, page_rows.sku`,
        {
          replacements: {
            page,
            limit,
            offset: (page - 1) * limit,
            periodDays,
            leadTimeDays,
            safetyDays,
            ...(warehouseId ? { warehouseId } : {}),
            ...(Array.isArray(branchIds) ? { branchIds } : {}),
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          },
          type: QueryTypes.SELECT
        }
      );
      const total = Number(rows[0]?.total ?? 0);
      return {
        data: rows.filter((row) => row.itemId).map((row) => ({
          itemType: row.itemType,
          itemId: row.itemId,
          itemName: row.item_name,
          sku: row.sku,
          unit: row.unit,
          unitCost: Number(row.unitCost),
          warehouseId: row.warehouseId,
          warehouseName: row.warehouseName,
          onHand: Number(row.onHand),
          reserved: Number(row.reserved),
          available: Number(row.available),
          soldQuantity: Number(row.soldQuantity),
          averageDailyDemand: Number(row.averageDailyDemand),
          targetStock: Number(row.targetStock),
          suggestedQuantity: Number(row.suggestedQuantity)
        })),
        assumptions: { periodDays, leadTimeDays, safetyDays },
        pagination: { page, limit, total }
      };
    },

    async createDraftPurchaseOrdersFromForecast({ warehouseId } = {}, actorId, branchIds = null) {
      const warehouseWhere = { active: true, ...(warehouseId ? { id: warehouseId } : {}) };
      if (Array.isArray(branchIds)) warehouseWhere.branchId = { [Op.in]: branchIds };
      const warehouses = await models.InventoryWarehouse.findAll({
        where: warehouseWhere,
        attributes: ['id', 'branchId'],
        order: [['id', 'ASC']]
      });
      const warehouseIds = warehouses.map((warehouse) => warehouse.id);
      if (!warehouseIds.length) return { createdOrders: [], skippedItems: 0, reason: 'NO_ACCESSIBLE_WAREHOUSE' };
      const settings = await models.InventoryReorderSetting.findAll({
        where: { warehouseId: { [Op.in]: warehouseIds } },
        order: [['warehouseId', 'ASC'], ['itemType', 'ASC']]
      });
      if (!settings.length) return { createdOrders: [], skippedItems: 0, reason: 'NO_REORDER_SETTINGS' };

      const [stockRows, demandRows, incomingRows] = await Promise.all([
        db.query(
          `SELECT l.warehouse_id AS "warehouseId", b.item_type AS "itemType",
                  COALESCE(b.product_id, b.raw_material_id) AS "itemId",
                  SUM(b.on_hand - b.reserved)::numeric::text AS available
           FROM inventory_balances b JOIN inventory_locations l ON l.id = b.location_id
           WHERE l.warehouse_id IN (:warehouseIds)
           GROUP BY l.warehouse_id, b.item_type, b.product_id, b.raw_material_id`,
          { replacements: { warehouseIds }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT l.warehouse_id AS "warehouseId", m.item_type AS "itemType",
                  COALESCE(m.product_id, m.raw_material_id) AS "itemId",
                  SUM(-m.quantity_delta)::numeric::text AS "soldQuantity"
           FROM inventory_movements m JOIN inventory_events e ON e.id = m.event_id AND e.event_type = 'sale'
           JOIN sales s ON s.id::text = e.reference AND s.status = 'done'
           JOIN inventory_locations l ON l.id = m.location_id
           WHERE l.warehouse_id IN (:warehouseIds)
             AND e.occurred_at >= CURRENT_DATE - INTERVAL '90 days'
             AND e.occurred_at < CURRENT_DATE + INTERVAL '1 day'
           GROUP BY l.warehouse_id, m.item_type, m.product_id, m.raw_material_id`,
          { replacements: { warehouseIds }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT po.warehouse_id AS "warehouseId", pol.item_type AS "itemType",
                  COALESCE(pol.product_id, pol.raw_material_id) AS "itemId",
                  SUM(GREATEST(pol.ordered_quantity - pol.received_quantity, 0))::numeric::text AS incoming
           FROM purchase_orders po JOIN purchase_order_lines pol ON pol.purchase_order_id = po.id
           WHERE po.warehouse_id IN (:warehouseIds)
             AND po.status IN ('draft', 'ordered', 'partially_received')
           GROUP BY po.warehouse_id, pol.item_type, pol.product_id, pol.raw_material_id`,
          { replacements: { warehouseIds }, type: QueryTypes.SELECT }
        )
      ]);
      const rowKey = (warehouse, itemType, itemId) => `${warehouse}:${itemType}:${itemId}`;
      const stockByItem = new Map(stockRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.available)]));
      const demandByItem = new Map(demandRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.soldQuantity)]));
      const incomingByItem = new Map(incomingRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.incoming)]));
      const productIds = settings.filter((setting) => setting.itemType === 'product').map((setting) => setting.productId);
      const rawMaterialIds = settings.filter((setting) => setting.itemType === 'raw-material').map((setting) => setting.rawMaterialId);
      const [products, materials] = await Promise.all([
        productIds.length ? models.Product.findAll({ where: { id: { [Op.in]: productIds }, active: true }, attributes: ['id', 'vendorId', 'costPrice'] }) : [],
        rawMaterialIds.length ? models.RawMaterial.findAll({ where: { id: { [Op.in]: rawMaterialIds }, active: true }, attributes: ['id', 'preferredVendorId', 'unitCost'] }) : []
      ]);
      const productById = new Map(products.map((item) => [item.id, item]));
      const materialById = new Map(materials.map((item) => [item.id, item]));
      const vendorIds = [...new Set([
        ...products.map((item) => item.vendorId),
        ...materials.map((item) => item.preferredVendorId)
      ].filter(Boolean))];
      const vendors = vendorIds.length ? await models.Vendor.findAll({
        where: { id: { [Op.in]: vendorIds }, active: true }, attributes: ['id']
      }) : [];
      const activeVendorIds = new Set(vendors.map((vendor) => vendor.id));
      const groups = new Map();
      let skippedItems = 0;
      for (const setting of settings) {
        const itemId = setting.itemType === 'product' ? setting.productId : setting.rawMaterialId;
        const key = rowKey(setting.warehouseId, setting.itemType, itemId);
        const available = stockByItem.get(key) ?? 0;
        const incoming = incomingByItem.get(key) ?? 0;
        const demand = demandByItem.get(key) ?? 0;
        const targetStock = Math.max(Number(setting.reorderPoint), demand / 90 * 21);
        if (available + incoming >= targetStock) continue;
        const item = setting.itemType === 'product' ? productById.get(itemId) : materialById.get(itemId);
        const vendorId = setting.itemType === 'product' ? item?.vendorId : item?.preferredVendorId;
        if (!item || !vendorId || !activeVendorIds.has(vendorId)) {
          skippedItems += 1;
          continue;
        }
        const quantity = Math.max(Number(setting.reorderQuantity), targetStock - available - incoming);
        if (quantity <= 0) continue;
        const groupKey = `${setting.warehouseId}:${vendorId}`;
        if (!groups.has(groupKey)) groups.set(groupKey, { warehouseId: setting.warehouseId, vendorId, items: [] });
        const cost = setting.itemType === 'product' ? item.costPrice : item.unitCost;
        groups.get(groupKey).items.push({
          itemType: setting.itemType,
          itemId,
          orderedQuantity: quantity.toFixed(3),
          unitCost: Number(cost ?? 0).toFixed(2)
        });
      }
      const { inventoryWorkflowService } = await import('./inventory-workflow-service.js');
      const createdOrders = [];
      for (const group of groups.values()) {
        const order = await inventoryWorkflowService.createPurchaseOrder({
          ...group,
          orderDate: clock().toISOString().slice(0, 10),
          notes: 'Draft otomatis dari forecast dan aturan stok minimum cabang.'
        }, actorId, branchIds);
        createdOrders.push(order);
      }
      return { createdOrders, skippedItems, evaluatedItems: settings.length };
    },

    async supplierScorecards({ days = 90, page = 1, limit = 20, search = '' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], periodDays: days, pagination: { page, limit, total: 0 } };
      const searchFilter = search ? 'AND v.name ILIKE $search' : '';
      const rows = await db.query(
        `WITH order_lines AS (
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
           WHERE v.active = true ${searchFilter}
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
         LEFT JOIN page_rows ON true ORDER BY page_rows.score DESC, page_rows.\"vendorName\"`,
        {
          bind: {
            days,
            branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]),
            limit,
            offset: (page - 1) * limit,
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          },
          type: QueryTypes.SELECT
        }
      );
      return {
        data: rows.filter((row) => row.vendorId).map((row) => ({
          vendorId: row.vendorId,
          vendorName: row.vendorName,
          orderCount: Number(row.orderCount),
          orderedQuantity: Number(row.orderedQuantity),
          receivedQuantity: Number(row.receivedQuantity),
          fulfillmentRate: Number(row.fulfillmentRate),
          onTimeRate: Number(row.onTimeRate),
          averageLeadDays: Number(row.averageLeadDays),
          returnCount: Number(row.returnCount),
          returnQuantity: Number(row.returnQuantity),
          returnRate: Number(row.returnRate),
          score: Number(row.score)
        })),
        periodDays: days,
        pagination: { page, limit, total: Number(rows[0]?.total ?? 0) }
      };
    },

    async stockAgeing({ search = '', warehouseId = null } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { summary: [], data: [] };
      if (warehouseId) {
        const warehouse = await models.InventoryWarehouse.findByPk(warehouseId);
        if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
        assertBranchAccess(warehouse.branchId, branchIds);
      }
      const rows = await db.query(`WITH balances AS (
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
          ORDER BY MAX(age_days) DESC,item_name,location_name LIMIT 1000`, {
        bind: { branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]), warehouseId, search, term: `%${search.replace(/[\\%_]/g, '\\$&')}%` },
        type: QueryTypes.SELECT
      });
      const summaryMap = new Map();
      for (const row of rows) {
        const current = summaryMap.get(row.ageBucket) ?? { ageBucket: row.ageBucket, quantity: 0, inventoryValue: 0, lineCount: 0 };
        current.quantity += Number(row.quantity); current.inventoryValue += Number(row.inventoryValue); current.lineCount += 1;
        summaryMap.set(row.ageBucket, current);
      }
      return { summary: [...summaryMap.values()].map((row) => ({ ...row, quantity: Number(row.quantity.toFixed(3)), inventoryValue: Number(row.inventoryValue.toFixed(2)) })), data: rows };
    },

    async auditReport({ from, to, page = 1, limit = 20, eventType = 'all', search = '' }, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { from, to, summary: { eventCount: 0, absoluteQuantityDelta: 0, absoluteValueDelta: 0, stocktakeLineCount: 0, writeoffLineCount: 0 }, data: [], pagination: { page, limit, total: 0 } };
      const eventFilter = eventType === 'all' ? '' : 'AND e.event_type = $eventType';
      const searchFilter = search
        ? 'AND (COALESCE(p.name, rm.name) ILIKE $search OR COALESCE(p.sku, rm.sku) ILIKE $search)'
        : '';
      const rows = await db.query(
        `WITH audit_rows AS (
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
             ${eventFilter} ${searchFilter}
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
         ORDER BY page_rows.\"occurredAt\" DESC, page_rows.\"eventId\", page_rows.\"itemName\"`,
        {
          bind: {
            fromDate: from,
            toDate: to,
            branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]),
            limit,
            offset: (page - 1) * limit,
            ...(eventType !== 'all' ? { eventType } : {}),
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          },
          type: QueryTypes.SELECT
        }
      );
      const summary = rows[0] ?? {};
      return {
        from,
        to,
        summary: {
          eventCount: Number(summary.eventCount ?? 0),
          absoluteQuantityDelta: Number(summary.absoluteQuantityDelta ?? 0),
          absoluteValueDelta: Number(summary.absoluteValueDelta ?? 0),
          stocktakeLineCount: Number(summary.stocktakeLineCount ?? 0),
          writeoffLineCount: Number(summary.writeoffLineCount ?? 0)
        },
        data: rows.filter((row) => row.eventId).map((row) => ({
          eventId: row.eventId,
          eventType: row.eventType,
          reference: row.reference,
          occurredAt: row.occurredAt,
          notes: row.notes,
          itemType: row.itemType,
          itemId: row.itemId,
          itemName: row.itemName,
          sku: row.sku,
          locationId: row.locationId,
          locationCode: row.locationCode,
          locationName: row.locationName,
          warehouseName: row.warehouseName,
          quantityDelta: Number(row.quantityDelta),
          unitCost: Number(row.unitCost),
          valueDelta: Number(row.valueDelta),
          actorName: row.actorName
        })),
        pagination: { page, limit, total: Number(summary.total ?? 0) }
      };
    },

    async listReservations({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await models.InventoryReservation.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: reservationIncludes.map((include) => include.as === 'location' && Array.isArray(branchIds)
          ? { ...include, required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'], required: true, where: { branchId: { [Op.in]: branchIds } } }] }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async createReservation(input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const Item = input.itemType === 'product' ? models.Product : models.RawMaterial;
        const item = await Item.findByPk(input.itemId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
        const location = await models.InventoryLocation.findByPk(input.locationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!location?.active || !location.warehouse?.active) {
          throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan atau nonaktif');
        }
        assertBranchAccess(location.warehouse.branchId, branchIds);
        const quantity = Number(input.quantity);
        const balance = await getBalance(input.itemType, input.itemId, location.id, transaction, true);
        const available = Number(balance.onHand) - Number(balance.reserved);
        const serialNumbers = input.serialNumbers ?? [];
        const submittedSerialNumbers = [...serialNumbers];
        if (item.trackingMode === 'serial_number' && quantity % 1 !== 0) {
          throw new AppError(400, 'SERIAL_QUANTITY_INVALID', 'Barang serial harus menggunakan jumlah bulat');
        }
        if (item.trackingMode === 'serial_number' &&
            serialNumbers.length && (quantity % 1 !== 0 || serialNumbers.length !== quantity)) {
          throw new AppError(400, 'SERIALS_REQUIRED', 'Nomor seri harus sama dengan jumlah reservasi');
        }
        if (item.trackingMode !== 'serial_number' && serialNumbers.length) {
          throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
        }
        let serialRows = [];
        if (item.trackingMode === 'serial_number') {
          const requestedSerialNumbers = serialNumbers.length
            ? serialNumbers
            : (await models.InventorySerial.findAll({
                where: {
                  ...itemKey(input.itemType, input.itemId),
                  locationId: location.id,
                  status: 'available',
                  isOnHold: false
                },
                order: [['serialNumber', 'ASC']],
                limit: quantity,
                transaction,
                lock: transaction.LOCK.UPDATE
              })).map((serial) => serial.serialNumber);
          serialRows = await models.InventorySerial.findAll({
            where: {
              ...itemKey(input.itemType, input.itemId),
              locationId: location.id,
              status: 'available',
              isOnHold: false,
              serialNumber: { [Op.in]: requestedSerialNumbers }
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (serialRows.length === quantity && await models.InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          })) {
            throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri dari lot yang ditahan tidak dapat direservasi');
          }
          serialNumbers.splice(
            0,
            serialNumbers.length,
            ...(submittedSerialNumbers.length || requestedSerialNumbers.length === quantity ? requestedSerialNumbers : [])
          );
        }
        const allocated = available >= quantity &&
          (item.trackingMode !== 'serial_number' || serialRows.length === quantity);
        if (allocated) {
          await balance.update({ reserved: (Number(balance.reserved) + quantity).toFixed(3) }, { transaction });
          for (const serial of serialRows) await serial.update({ status: 'reserved' }, { transaction });
        }
        return models.InventoryReservation.create({
          id: idGenerator(),
          ...itemKey(input.itemType, input.itemId),
          locationId: location.id,
          quantity: quantity.toFixed(3),
          status: allocated ? 'reserved' : 'backordered',
          serialNumbers: allocated ? serialRows.map((serial) => serial.serialNumber) : serialNumbers,
          reference: input.reference ?? null,
          requestedBy: actorId,
          allocatedAt: allocated ? clock() : null,
          expiresAt: new Date(clock().getTime() + reservationTtlHours * 60 * 60 * 1000)
        }, { transaction });
      });
    },

    async allocateReservation(id, branchIds = null) {
      return db.transaction(async (transaction) => {
        const reservation = await models.InventoryReservation.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!reservation) throw new AppError(404, 'RESERVATION_NOT_FOUND', 'Reservasi tidak ditemukan');
        await getLocationInScope(reservation.locationId, branchIds, transaction);
        if (reservation.status !== 'backordered') {
          throw new AppError(409, 'RESERVATION_NOT_BACKORDERED', 'Hanya backorder yang dapat dialokasikan');
        }
        if (reservation.expiresAt && new Date(reservation.expiresAt) <= clock()) {
          throw new AppError(409, 'RESERVATION_EXPIRED', 'Masa berlaku reservasi telah berakhir');
        }
        const itemId = reservation.productId ?? reservation.rawMaterialId;
        const balance = await getBalance(reservation.itemType, itemId, reservation.locationId, transaction, true);
        const quantity = Number(reservation.quantity);
        if (Number(balance.onHand) - Number(balance.reserved) < quantity) {
          throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Stok tersedia belum cukup untuk mengalokasikan backorder');
        }
        const Item = reservation.itemType === 'product' ? models.Product : models.RawMaterial;
        const item = await Item.findByPk(itemId, { transaction, lock: transaction.LOCK.UPDATE });
        let serialRows = [];
        if (item.trackingMode === 'serial_number') {
          const serialNumbers = reservation.serialNumbers?.length
            ? reservation.serialNumbers
            : (await models.InventorySerial.findAll({
                where: { ...itemKey(reservation.itemType, itemId), locationId: reservation.locationId, status: 'available', isOnHold: false },
                order: [['serialNumber', 'ASC']],
                limit: quantity,
                transaction,
                lock: transaction.LOCK.UPDATE
              })).map((serial) => serial.serialNumber);
          if (serialNumbers.length !== quantity) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Belum tersedia nomor seri yang cukup untuk reservasi ini');
          }
          serialRows = await models.InventorySerial.findAll({
            where: {
              ...itemKey(reservation.itemType, itemId),
              locationId: reservation.locationId,
              status: 'available',
              isOnHold: false,
              serialNumber: { [Op.in]: serialNumbers }
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (serialRows.length !== quantity) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Nomor seri reservasi tidak tersedia');
          }
          if (await models.InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          })) {
            throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri dari lot yang ditahan tidak dapat direservasi');
          }
          for (const serial of serialRows) await serial.update({ status: 'reserved' }, { transaction });
          await reservation.update({ serialNumbers }, { transaction });
        }
        await balance.update({ reserved: (Number(balance.reserved) + quantity).toFixed(3) }, { transaction });
        await reservation.update({ status: 'reserved', allocatedAt: clock() }, { transaction });
        return reservation;
      });
    },

    async releaseReservation(id, branchIds = null) {
      return db.transaction(async (transaction) => {
        const reservation = await models.InventoryReservation.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!reservation) throw new AppError(404, 'RESERVATION_NOT_FOUND', 'Reservasi tidak ditemukan');
        await getLocationInScope(reservation.locationId, branchIds, transaction);
        return transitionReservation(reservation, 'released', transaction);
      });
    },

    async expireReservations(now = clock()) {
      const reservations = await models.InventoryReservation.findAll({
        where: {
          status: { [Op.in]: ['reserved', 'backordered'] },
          expiresAt: { [Op.lte]: now }
        },
        order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
        limit: 500
      });
      const expired = [];
      for (const candidate of reservations) {
        const result = await db.transaction(async (transaction) => {
          const reservation = await models.InventoryReservation.findByPk(candidate.id, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!reservation ||
              !['reserved', 'backordered'].includes(reservation.status) ||
              !reservation.expiresAt ||
              new Date(reservation.expiresAt) > now) return null;
          await transitionReservation(reservation, 'expired', transaction);
          return reservation.id;
        });
        if (result) expired.push(result);
      }
      return expired;
    },

    async allocateAvailableBackorders(now = clock()) {
      const reservations = await models.InventoryReservation.findAll({
        where: {
          status: 'backordered',
          [Op.or]: [
            { expiresAt: null },
            { expiresAt: { [Op.gt]: now } }
          ]
        },
        order: [['createdAt', 'ASC']],
        limit: 100
      });
      const allocated = [];
      let blockedByStock = false;
      const queues = new Map();
      for (const reservation of reservations) {
        const itemId = reservation.productId ?? reservation.rawMaterialId;
        const key = `${reservation.locationId}:${reservation.itemType}:${itemId}`;
        if (!queues.has(key)) queues.set(key, []);
        queues.get(key).push(reservation);
      }
      for (const queue of queues.values()) {
        for (const reservation of queue) {
          try {
            await this.allocateReservation(reservation.id);
            allocated.push(reservation.id);
          } catch (error) {
            if (error.code === 'INSUFFICIENT_AVAILABLE_STOCK') {
              blockedByStock = true;
              break;
            }
            throw error;
          }
        }
      }
      return { allocated, blockedByStock };
    },

    async listBins({ page = 1, limit = 20, warehouseId } = {}, branchIds = null) {
      if (warehouseId && Array.isArray(branchIds)) assertBranchAccess((await models.InventoryWarehouse.findByPk(warehouseId))?.branchId, branchIds);
      const result = await models.InventoryLocation.findAndCountAll({
        where: { locationType: 'bin', active: true, ...(warehouseId ? { warehouseId } : {}) },
        include: [
          { model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'], ...(Array.isArray(branchIds) ? { required: true, where: { branchId: { [Op.in]: branchIds } } } : {}) },
          { model: models.InventoryLocation, as: 'parentLocation', attributes: ['id', 'code', 'name'], required: false }
        ],
        order: [['warehouseId', 'ASC'], ['code', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async capacityReport({ page = 1, limit = 50, warehouseId } = {}, branchIds = null) {
      if (warehouseId && Array.isArray(branchIds)) assertBranchAccess((await models.InventoryWarehouse.findByPk(warehouseId))?.branchId, branchIds);
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const rows = await db.query(`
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
            AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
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
            AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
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
      `, {
        replacements: {
          warehouseId: warehouseId ?? null,
          branchIds: Array.isArray(branchIds) ? branchIds : null,
          limit,
          offset: (page - 1) * limit
        },
        type: QueryTypes.SELECT
      });
      return {
        data: rows.map((row) => ({
          scope: row.scope,
          resourceId: row.resource_id,
          code: row.code,
          name: row.name,
          warehouseId: row.warehouseId,
          branchId: row.branchId,
          capacityQuantity: row.capacityQuantity === null ? null : Number(row.capacityQuantity),
          usedQuantity: Number(row.usedQuantity),
          utilizationPercent: row.utilizationPercent === null ? null : Number(row.utilizationPercent),
          alertThresholdPercent: Number(row.alertThresholdPercent),
          overCapacity: row.overCapacity,
          alert: row.alert
        })),
        pagination: { page, limit, total: Number(rows[0]?.total ?? 0) }
      };
    },

    async updateWarehouseCapacity(id, input, branchIds = null) {
      const warehouse = await models.InventoryWarehouse.findByPk(id);
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      await warehouse.update({
        ...(Object.hasOwn(input, 'capacityQuantity') ? { capacityQuantity: input.capacityQuantity } : {}),
        ...(input.capacityAlertThreshold !== undefined ? { capacityAlertThreshold: input.capacityAlertThreshold } : {})
      });
      return warehouse;
    },

    async updateBinCapacity(id, input, branchIds = null) {
      const location = await models.InventoryLocation.findByPk(id);
      if (!location?.active || location.locationType !== 'bin') {
        throw new AppError(404, 'INVENTORY_BIN_NOT_FOUND', 'Bin aktif tidak ditemukan');
      }
      await getLocationInScope(location.id, branchIds);
      await location.update({
        ...(Object.hasOwn(input, 'capacityQuantity') ? { capacityQuantity: input.capacityQuantity } : {}),
        ...(input.capacityAlertThreshold !== undefined ? { capacityAlertThreshold: input.capacityAlertThreshold } : {})
      });
      return location;
    },

    async branchReplenishmentRecommendations({ page = 1, limit = 50, minimumQuantity = 0 } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const rows = await db.query(`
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
          SELECT source.branch_id AS "sourceBranchId", sb.code AS "sourceBranchCode",
                 sb.name AS "sourceBranchName", source.warehouse_id AS "sourceWarehouseId",
                 sw.code AS "sourceWarehouseCode", sw.name AS "sourceWarehouseName",
                 destination.branch_id AS "destinationBranchId", db.code AS "destinationBranchCode",
                 db.name AS "destinationBranchName", destination.warehouse_id AS "destinationWarehouseId",
                 dw.code AS "destinationWarehouseCode", dw.name AS "destinationWarehouseName",
                 source.item_type AS "itemType",
                 COALESCE(source.product_id, source.raw_material_id) AS "itemId",
                 COALESCE(p.sku, rm.sku) AS sku, COALESCE(p.name, rm.name) AS "itemName",
                 COALESCE(p.unit, rm.unit) AS unit,
                 source.available::text AS "sourceAvailable",
                 destination.available::text AS "destinationAvailable",
                 GREATEST(source.reorder_point - source.available, 0)::text AS "destinationShortage",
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
            AND (:branchIds::uuid[] IS NULL OR ("sourceBranchId" = ANY(:branchIds::uuid[]) AND "destinationBranchId" = ANY(:branchIds::uuid[])))
        )
        SELECT filtered.*, COUNT(*) OVER()::integer AS total
        FROM filtered
        ORDER BY "recommendedQuantity"::numeric DESC, "destinationBranchName", sku
        LIMIT :limit OFFSET :offset
      `, {
        replacements: { minimumQuantity, branchIds: Array.isArray(branchIds) ? branchIds : null, limit, offset: (page - 1) * limit },
        type: QueryTypes.SELECT
      });
      return {
        data: rows.map((row) => ({
          sourceBranchId: row.sourceBranchId,
          sourceBranchCode: row.sourceBranchCode,
          sourceBranchName: row.sourceBranchName,
          sourceWarehouseId: row.sourceWarehouseId,
          sourceWarehouseCode: row.sourceWarehouseCode,
          sourceWarehouseName: row.sourceWarehouseName,
          destinationBranchId: row.destinationBranchId,
          destinationBranchCode: row.destinationBranchCode,
          destinationBranchName: row.destinationBranchName,
          destinationWarehouseId: row.destinationWarehouseId,
          destinationWarehouseCode: row.destinationWarehouseCode,
          destinationWarehouseName: row.destinationWarehouseName,
          itemType: row.itemType,
          itemId: row.itemId,
          sku: row.sku,
          itemName: row.itemName,
          unit: row.unit,
          sourceAvailable: Number(row.sourceAvailable),
          destinationAvailable: Number(row.destinationAvailable),
          destinationShortage: Number(row.destinationShortage),
          recommendedQuantity: Number(row.recommendedQuantity)
        })),
        pagination: { page, limit, total: Number(rows[0]?.total ?? 0) }
      };
    },

    async createBin(input, branchIds = null) {
      const warehouse = await models.InventoryWarehouse.findByPk(input.warehouseId);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      if (input.parentLocationId) {
        const parent = await models.InventoryLocation.findByPk(input.parentLocationId);
        if (!parent?.active || parent.warehouseId !== warehouse.id || parent.locationType === 'bin') {
          throw new AppError(400, 'INVALID_BIN_PARENT', 'Lokasi induk harus aktif dan berada di gudang yang sama');
        }
      }
      return models.InventoryLocation.create({
        id: idGenerator(),
        warehouseId: warehouse.id,
        parentLocationId: input.parentLocationId ?? null,
        locationType: 'bin',
        code: input.code,
        name: input.name,
        capacityQuantity: input.capacityQuantity ?? null,
        capacityAlertThreshold: input.capacityAlertThreshold ?? 90
      });
    },

    async listPutawayTasks({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await models.InventoryPutawayTask.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: putawayIncludes.map((include) => ['sourceLocation', 'binLocation'].includes(include.as) && Array.isArray(branchIds)
          ? { ...include, required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }] }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async createPutawayTask(input, actorId, branchIds = null) {
      const [source, bin] = await Promise.all([
        models.InventoryLocation.findByPk(input.fromLocationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
        }),
        models.InventoryLocation.findByPk(input.binLocationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
        })
      ]);
      if (!source?.active || !bin?.active || bin.locationType !== 'bin' ||
          source.warehouseId !== bin.warehouseId || source.id === bin.id) {
        throw new AppError(400, 'INVALID_PUTAWAY_LOCATIONS', 'Lokasi asal dan bin tujuan harus aktif pada gudang yang sama');
      }
      assertBranchAccess(source.warehouse?.branchId, branchIds);
      const Item = input.itemType === 'product' ? models.Product : models.RawMaterial;
      const item = await Item.findByPk(input.itemId);
      if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
      const sourceBalance = await models.InventoryBalance.findOne({
        where: { ...itemKey(input.itemType, input.itemId), locationId: source.id }
      });
      if (!sourceBalance || Number(sourceBalance.onHand) - Number(sourceBalance.reserved) < Number(input.quantity)) {
        throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Stok tersedia di lokasi asal tidak cukup untuk tugas putaway');
      }
      return models.InventoryPutawayTask.create({
        id: idGenerator(),
        ...itemKey(input.itemType, input.itemId),
        fromLocationId: source.id,
        binLocationId: bin.id,
        quantity: input.quantity,
        reference: input.reference ?? null,
        createdBy: actorId
      });
    },

    async completePutawayTask(id, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const task = await models.InventoryPutawayTask.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!task) throw new AppError(404, 'PUTAWAY_TASK_NOT_FOUND', 'Tugas putaway tidak ditemukan');
        await getLocationInScope(task.fromLocationId, branchIds, transaction);
        await getLocationInScope(task.binLocationId, branchIds, transaction);
        if (task.status !== 'pending') throw new AppError(409, 'PUTAWAY_TASK_NOT_PENDING', 'Tugas putaway tidak lagi menunggu');
        await inventory.transfer({
          fromLocationId: task.fromLocationId,
          toLocationId: task.binLocationId,
          reference: task.reference ?? `PUTAWAY-${task.id}`,
          notes: 'Inventory putaway',
          lines: [{
            itemType: task.itemType,
            itemId: task.productId ?? task.rawMaterialId,
            quantity: task.quantity
          }]
        }, actorId, transaction);
        await task.update({ status: 'completed', completedBy: actorId, completedAt: new Date() }, { transaction });
        return task;
      });
    }
  };
}

export const inventoryPlanningService = createInventoryPlanningService();
