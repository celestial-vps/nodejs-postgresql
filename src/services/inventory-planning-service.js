import { randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { inventoryService } from './inventory-service.js';
import { InventoryPlanningRepository } from '../repositories/inventory-planning-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { InventoryPlanningDataRepository } from '../repositories/inventory-planning-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new InventoryPlanningDataRepository();

const itemKey = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryPlanningService({
  db,
  inventory = inventoryService,
  models = InventoryPlanningDataRepository.modelsDefaults,
  idGenerator = randomUUID,
  reservationTtlHours = config.inventoryReservationMaintenance.ttlHours,
  clock = () => new Date()
} = {}) {
  const sqlRepository = new InventoryPlanningRepository(db);
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function getLocationInScope(locationId, branchIds, transaction) {
    const location = await dataRepository.getLocationInScopeInventoryLocationFindByPk(models, locationId, transaction);
    if (!location?.active || !location.warehouse?.active) throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan');
    assertBranchAccess(location.warehouse.branchId, branchIds);
    return location;
  }

  async function locationIdsInScope(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const rows = await dataRepository.locationIdsInScopeInventoryLocationFindAll(models, branchIds);
    return rows.map(({ id }) => id);
  }

  const reservationIncludes = dataRepository.createInventoryPlanningServiceCondition(models);

  const putawayIncludes = dataRepository.createInventoryPlanningServiceCondition2(models);

  async function getBalance(itemType, itemId, locationId, transaction, lock = false) {
    const key = itemKey(itemType, itemId);
    const [balance] = await dataRepository.getBalanceInventoryBalanceFindOrCreate(models, key, locationId, transaction);
    if (lock) await records.reload(balance, { transaction, lock: transaction.LOCK.UPDATE });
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
      await records.update(balance, { reserved: reserved.toFixed(3) }, { transaction });
      for (const serialNumber of reservation.serialNumbers ?? []) {
        const serial = await dataRepository.transitionReservationInventorySerialFindOne(models, itemKey, reservation, itemId, serialNumber, transaction);
        if (!serial) throw new AppError(409, 'RESERVATION_SERIAL_MISMATCH', 'Nomor seri reservasi tidak konsisten');
        await records.update(serial, { status: 'available' }, { transaction });
      }
    }
    const transitionedAt = clock();
    await records.update(reservation, {
      status,
      ...(status === 'expired' ? { expiredAt: transitionedAt } : { releasedAt: transitionedAt })
    }, { transaction });
    return reservation;
  }

  return {
    async forecast({ page = 1, limit = 20, search = '', warehouseId, periodDays = 90, leadTimeDays = 14, safetyDays = 7 }, branchIds = null) {
      if (warehouseId && Array.isArray(branchIds)) {
        const warehouse = await dataRepository.forecastInventoryWarehouseFindByPk(models, warehouseId);
        if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
        assertBranchAccess(warehouse.branchId, branchIds);
      }
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], assumptions: { periodDays, leadTimeDays, safetyDays }, pagination: { page, limit, total: 0 } };
      const rows = await sqlRepository.forecast({
            page,
            limit,
            offset: (page - 1) * limit,
            periodDays,
            leadTimeDays,
            safetyDays,
            ...(warehouseId ? { warehouseId } : {}),
            ...(Array.isArray(branchIds) ? { branchIds } : {}),
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          });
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
      if (Array.isArray(branchIds)) warehouseWhere.branchId = dataRepository.createDraftPurchaseOrdersFromForecastCondition(branchIds);
      const warehouses = await dataRepository.createDraftPurchaseOrdersFromForecastInventoryWarehouseFindAll(models, warehouseWhere);
      const warehouseIds = warehouses.map((warehouse) => warehouse.id);
      if (!warehouseIds.length) return { createdOrders: [], skippedItems: 0, reason: 'NO_ACCESSIBLE_WAREHOUSE' };
      const settings = await dataRepository.createDraftPurchaseOrdersFromForecastInventoryReorderSettingFindAll(models, warehouseIds);
      if (!settings.length) return { createdOrders: [], skippedItems: 0, reason: 'NO_REORDER_SETTINGS' };

      const [stockRows, demandRows, incomingRows] = await Promise.all([
        sqlRepository.createDraftPurchaseOrdersFromForecastInventoryBalances({ warehouseIds }),
        sqlRepository.createDraftPurchaseOrdersFromForecastInventoryMovements({ warehouseIds }),
        sqlRepository.createDraftPurchaseOrdersFromForecast({ warehouseIds })
      ]);
      const rowKey = (warehouse, itemType, itemId) => `${warehouse}:${itemType}:${itemId}`;
      const stockByItem = new Map(stockRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.available)]));
      const demandByItem = new Map(demandRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.soldQuantity)]));
      const incomingByItem = new Map(incomingRows.map((row) => [rowKey(row.warehouseId, row.itemType, row.itemId), Number(row.incoming)]));
      const productIds = settings.filter((setting) => setting.itemType === 'product').map((setting) => setting.productId);
      const rawMaterialIds = settings.filter((setting) => setting.itemType === 'raw-material').map((setting) => setting.rawMaterialId);
      const [products, materials] = await Promise.all([
        productIds.length ? dataRepository.createDraftPurchaseOrdersFromForecastProductFindAll(models, productIds) : [],
        rawMaterialIds.length ? dataRepository.createDraftPurchaseOrdersFromForecastRawMaterialFindAll(models, rawMaterialIds) : []
      ]);
      const productById = new Map(products.map((item) => [item.id, item]));
      const materialById = new Map(materials.map((item) => [item.id, item]));
      const vendorIds = [...new Set([
        ...products.map((item) => item.vendorId),
        ...materials.map((item) => item.preferredVendorId)
      ].filter(Boolean))];
      const vendors = vendorIds.length ? await dataRepository.createDraftPurchaseOrdersFromForecastVendorFindAll(models, vendorIds) : [];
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
      const rows = await sqlRepository.supplierScorecards({
            days,
            branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]),
            limit,
            offset: (page - 1) * limit,
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          });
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
        const warehouse = await dataRepository.stockAgeingInventoryWarehouseFindByPk(models, warehouseId);
        if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
        assertBranchAccess(warehouse.branchId, branchIds);
      }
      const rows = await sqlRepository.statement({ branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]), warehouseId, search, term: `%${search.replace(/[\\%_]/g, '\\$&')}%` });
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
      const rows = await sqlRepository.auditReport({
            fromDate: from,
            toDate: to,
            branchIds: branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]),
            limit,
            offset: (page - 1) * limit,
            ...(eventType !== 'all' ? { eventType } : {}),
            ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
          });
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
      const result = await dataRepository.listReservationsInventoryReservationFindAndCountAll(models, status, reservationIncludes, branchIds, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async createReservation(input, actorId, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const Item = input.itemType === 'product' ? models.Product : models.RawMaterial;
        const item = await dataRepository.createReservationItemFindByPk(Item, input, transaction);
        if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
        const location = await dataRepository.createReservationInventoryLocationFindByPk(models, input, transaction);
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
            : (await dataRepository.createReservationInventorySerialFindAll(models, itemKey, input, location, quantity, transaction)).map((serial) => serial.serialNumber);
          serialRows = await dataRepository.createReservationInventorySerialFindAll2(models, itemKey, input, location, requestedSerialNumbers, transaction);
          if (serialRows.length === quantity && await dataRepository.createReservationInventoryLotFindOne(models, serialRows, transaction)) {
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
          await records.update(balance, { reserved: (Number(balance.reserved) + quantity).toFixed(3) }, { transaction });
          for (const serial of serialRows) await records.update(serial, { status: 'reserved' }, { transaction });
        }
        return dataRepository.createReservationInventoryReservationCreate(models, idGenerator, itemKey, input, location, quantity, allocated, serialRows, serialNumbers, actorId, clock, reservationTtlHours, transaction);
      });
    },

    async allocateReservation(id, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const reservation = await dataRepository.allocateReservationInventoryReservationFindByPk(models, id, transaction);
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
        const item = await dataRepository.allocateReservationItemFindByPk2(Item, itemId, transaction);
        let serialRows = [];
        if (item.trackingMode === 'serial_number') {
          const serialNumbers = reservation.serialNumbers?.length
            ? reservation.serialNumbers
            : (await dataRepository.allocateReservationInventorySerialFindAll3(models, itemKey, reservation, itemId, quantity, transaction)).map((serial) => serial.serialNumber);
          if (serialNumbers.length !== quantity) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Belum tersedia nomor seri yang cukup untuk reservasi ini');
          }
          serialRows = await dataRepository.allocateReservationInventorySerialFindAll4(models, itemKey, reservation, itemId, serialNumbers, transaction);
          if (serialRows.length !== quantity) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Nomor seri reservasi tidak tersedia');
          }
          if (await dataRepository.allocateReservationInventoryLotFindOne2(models, serialRows, transaction)) {
            throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri dari lot yang ditahan tidak dapat direservasi');
          }
          for (const serial of serialRows) await records.update(serial, { status: 'reserved' }, { transaction });
          await records.update(reservation, { serialNumbers }, { transaction });
        }
        await records.update(balance, { reserved: (Number(balance.reserved) + quantity).toFixed(3) }, { transaction });
        await records.update(reservation, { status: 'reserved', allocatedAt: clock() }, { transaction });
        return reservation;
      });
    },

    async releaseReservation(id, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const reservation = await dataRepository.releaseReservationInventoryReservationFindByPk2(models, id, transaction);
        if (!reservation) throw new AppError(404, 'RESERVATION_NOT_FOUND', 'Reservasi tidak ditemukan');
        await getLocationInScope(reservation.locationId, branchIds, transaction);
        return transitionReservation(reservation, 'released', transaction);
      });
    },

    async expireReservations(now = clock()) {
      const reservations = await dataRepository.expireReservationsInventoryReservationFindAll(models, now);
      const expired = [];
      for (const candidate of reservations) {
        const result = await new TransactionManager(db).run(async (transaction) => {
          const reservation = await dataRepository.expireReservationsInventoryReservationFindByPk3(models, candidate, transaction);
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
      const reservations = await dataRepository.allocateAvailableBackordersInventoryReservationFindAll(models, now);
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
      if (warehouseId && Array.isArray(branchIds)) assertBranchAccess((await dataRepository.listBinsInventoryWarehouseFindByPk(models, warehouseId))?.branchId, branchIds);
      const result = await dataRepository.listBinsInventoryLocationFindAndCountAll(models, warehouseId, branchIds, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async capacityReport({ page = 1, limit = 50, warehouseId } = {}, branchIds = null) {
      if (warehouseId && Array.isArray(branchIds)) assertBranchAccess((await dataRepository.capacityReportInventoryWarehouseFindByPk(models, warehouseId))?.branchId, branchIds);
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const rows = await sqlRepository.capacityReport({
          warehouseId: warehouseId ?? null,
          branchIds: Array.isArray(branchIds) ? branchIds : null,
          limit,
          offset: (page - 1) * limit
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
      const warehouse = await dataRepository.updateWarehouseCapacityInventoryWarehouseFindByPk(models, id);
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      await records.update(warehouse, {
        ...(Object.hasOwn(input, 'capacityQuantity') ? { capacityQuantity: input.capacityQuantity } : {}),
        ...(input.capacityAlertThreshold !== undefined ? { capacityAlertThreshold: input.capacityAlertThreshold } : {})
      });
      return warehouse;
    },

    async updateBinCapacity(id, input, branchIds = null) {
      const location = await dataRepository.updateBinCapacityInventoryLocationFindByPk(models, id);
      if (!location?.active || location.locationType !== 'bin') {
        throw new AppError(404, 'INVENTORY_BIN_NOT_FOUND', 'Bin aktif tidak ditemukan');
      }
      await getLocationInScope(location.id, branchIds);
      await records.update(location, {
        ...(Object.hasOwn(input, 'capacityQuantity') ? { capacityQuantity: input.capacityQuantity } : {}),
        ...(input.capacityAlertThreshold !== undefined ? { capacityAlertThreshold: input.capacityAlertThreshold } : {})
      });
      return location;
    },

    async branchReplenishmentRecommendations({ page = 1, limit = 50, minimumQuantity = 0 } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const rows = await sqlRepository.branchReplenishmentRecommendations({ minimumQuantity, branchIds: Array.isArray(branchIds) ? branchIds : null, limit, offset: (page - 1) * limit });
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
      const warehouse = await dataRepository.createBinInventoryWarehouseFindByPk(models, input);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      if (input.parentLocationId) {
        const parent = await dataRepository.createBinInventoryLocationFindByPk(models, input);
        if (!parent?.active || parent.warehouseId !== warehouse.id || parent.locationType === 'bin') {
          throw new AppError(400, 'INVALID_BIN_PARENT', 'Lokasi induk harus aktif dan berada di gudang yang sama');
        }
      }
      return dataRepository.createBinInventoryLocationCreate(models, idGenerator, warehouse, input);
    },

    async listPutawayTasks({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await dataRepository.listPutawayTasksInventoryPutawayTaskFindAndCountAll(models, status, putawayIncludes, branchIds, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async createPutawayTask(input, actorId, branchIds = null) {
      const [source, bin] = await Promise.all([
        dataRepository.createPutawayTaskInventoryLocationFindByPk(models, input),
        dataRepository.createPutawayTaskInventoryLocationFindByPk2(models, input)
      ]);
      if (!source?.active || !bin?.active || bin.locationType !== 'bin' ||
          source.warehouseId !== bin.warehouseId || source.id === bin.id) {
        throw new AppError(400, 'INVALID_PUTAWAY_LOCATIONS', 'Lokasi asal dan bin tujuan harus aktif pada gudang yang sama');
      }
      assertBranchAccess(source.warehouse?.branchId, branchIds);
      const Item = input.itemType === 'product' ? models.Product : models.RawMaterial;
      const item = await dataRepository.createPutawayTaskItemFindByPk(Item, input);
      if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
      const sourceBalance = await dataRepository.createPutawayTaskInventoryBalanceFindOne(models, itemKey, input, source);
      if (!sourceBalance || Number(sourceBalance.onHand) - Number(sourceBalance.reserved) < Number(input.quantity)) {
        throw new AppError(409, 'INSUFFICIENT_AVAILABLE_STOCK', 'Stok tersedia di lokasi asal tidak cukup untuk tugas putaway');
      }
      return dataRepository.createPutawayTaskInventoryPutawayTaskCreate(models, idGenerator, itemKey, input, source, bin, actorId);
    },

    async completePutawayTask(id, actorId, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const task = await dataRepository.completePutawayTaskInventoryPutawayTaskFindByPk(models, id, transaction);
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
        await records.update(task, { status: 'completed', completedBy: actorId, completedAt: new Date() }, { transaction });
        return task;
      });
    }
  };
}

export const inventoryPlanningService = createInventoryPlanningService();
