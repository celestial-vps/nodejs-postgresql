import { AppError } from '../utils/errors.js';
import { assertUserCanAccessWarehouse } from './branch-access-service.js';
import { beginInventoryOperation, completeInventoryOperation } from '../utils/inventory-idempotency.js';
import { postInventoryAdjustmentJournal } from './accounting-service.js';
import { InventoryRepository } from '../repositories/inventory-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { InventoryDataRepository } from '../repositories/inventory-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new InventoryDataRepository();

const keyFor = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryService({
  db,
  accountingPoster = postInventoryAdjustmentJournal
} = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new InventoryRepository(db);
  async function getItem(itemType, itemId, transaction, lock = false) {
    const Model = dataRepository.itemModel(itemType);
    const item = await dataRepository.getItemModelFindByPk(Model, itemId, transaction, lock);
    if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
    return item;
  }

  async function getLocation(locationId, transaction, lock = false, branchIds = null) {
    const location = await dataRepository.getLocationInventoryLocationFindByPk(locationId, transaction, lock);
    const warehouse = location
      ? await dataRepository.getLocationInventoryWarehouseFindByPk(location, transaction)
      : null;
    if (location) location.setDataValue('warehouse', warehouse);
    if (!location?.active || !warehouse?.active) {
      throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan atau nonaktif');
    }
    assertBranchAccess(warehouse.branchId, branchIds);
    return location;
  }

  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function assertWarehouseAccess(warehouseId, branchIds, transaction) {
    if (!Array.isArray(branchIds)) return;
    const warehouse = await dataRepository.assertWarehouseAccessInventoryWarehouseFindByPk(warehouseId, transaction);
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    assertBranchAccess(warehouse.branchId, branchIds);
  }

  async function branchLocationIds(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const locations = await dataRepository.branchLocationIdsInventoryLocationFindAll(branchIds);
    return locations.map(({ id }) => id);
  }

  async function defaultLocation(transaction, warehouseId, branchIds = null) {
    const setting = warehouseId ? null : await dataRepository.defaultLocationInventorySettingFindByPk(transaction);
    const warehouse = warehouseId
      ? await dataRepository.defaultLocationInventoryWarehouseFindByPk(warehouseId, transaction)
      : Array.isArray(branchIds)
      ? await dataRepository.defaultLocationInventoryWarehouseFindOne(branchIds, transaction)
      : setting
      ? await dataRepository.defaultLocationInventoryWarehouseFindByPk2(setting, transaction)
      : await dataRepository.defaultLocationInventoryWarehouseFindOne2(transaction);
    if (warehouseId && !warehouse?.active) {
      throw new AppError(400, 'INVALID_POS_WAREHOUSE', 'Gudang POS yang dipilih tidak aktif atau tidak ditemukan');
    }
    if (!warehouse?.active) throw new AppError(Array.isArray(branchIds) ? 404 : 500,
      Array.isArray(branchIds) ? 'WAREHOUSE_NOT_FOUND' : 'INVENTORY_CONFIGURATION_ERROR',
      Array.isArray(branchIds) ? 'Tidak ada gudang aktif pada cabang akun' : 'Gudang POS default tidak tersedia');
    assertBranchAccess(warehouse.branchId, branchIds);
    const location = await dataRepository.defaultLocationInventoryLocationFindOne(warehouse, transaction);
    if (warehouseId && !location) {
      throw new AppError(409, 'POS_WAREHOUSE_UNAVAILABLE', 'Gudang POS yang dipilih tidak memiliki lokasi aktif');
    }
    if (!location) throw new AppError(500, 'INVENTORY_CONFIGURATION_ERROR', 'Lokasi gudang POS default tidak tersedia');
    return { warehouse, location };
  }

  async function getBalance(itemType, itemId, locationId, transaction, lock = false) {
    const [balance] = await dataRepository.getBalanceInventoryBalanceFindOrCreate(keyFor, itemType, itemId, locationId, transaction, lock);
    if (lock) await records.reload(balance, { transaction, lock: transaction.LOCK.UPDATE });
    return balance;
  }

  async function consumeReservationForSale({
    reservationId, saleId, itemId, quantity, serialNumbers, actorId, warehouseId
  }, event, transaction) {
    const reservation = await dataRepository.consumeReservationForSaleInventoryReservationFindByPk(reservationId, transaction);
    if (!reservation || reservation.status !== 'reserved') {
      throw new AppError(409, 'RESERVATION_UNAVAILABLE', 'Reservasi tidak tersedia untuk checkout');
    }
    if (reservation.requestedBy !== actorId) {
      throw new AppError(403, 'RESERVATION_OWNER_MISMATCH', 'Reservasi hanya dapat digunakan oleh kasir yang membuatnya');
    }
    const reservedItemId = reservation.productId ?? reservation.rawMaterialId;
    const location = await getLocation(reservation.locationId, transaction, true);
    if (reservation.itemType !== 'product' || reservedItemId !== itemId ||
        Number(reservation.quantity) !== Number(quantity) ||
        location.locationType !== 'storage' ||
        (warehouseId && location.warehouseId !== warehouseId)) {
      throw new AppError(409, 'RESERVATION_MISMATCH', 'Barang, jumlah, atau gudang tidak cocok dengan reservasi');
    }
    const item = await getItem('product', itemId, transaction, true);
    if (item.trackingMode === 'serial_number') {
      const reservedSerials = reservation.serialNumbers ?? [];
      if (reservedSerials.length !== Number(quantity) ||
          [...reservedSerials].sort().join('\n') !== [...(serialNumbers ?? [])].sort().join('\n')) {
        throw new AppError(409, 'RESERVATION_SERIAL_MISMATCH', 'Nomor seri checkout harus sama dengan serial yang direservasi');
      }
      const rows = await dataRepository.consumeReservationForSaleInventorySerialFindAll(keyFor, itemId, location, reservedSerials, transaction);
      if (rows.length !== reservedSerials.length) throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Serial reservasi tidak tersedia');
      for (const serial of rows) await records.update(serial, { status: 'available' }, { transaction });
    } else if ((reservation.serialNumbers ?? []).length || (serialNumbers ?? []).length) {
      throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Reservasi ini tidak mendukung nomor seri');
    }
    const balance = await getBalance('product', itemId, location.id, transaction, true);
    const reserved = Number(balance.reserved) - Number(quantity);
    if (reserved < -0.000001) {
      throw new AppError(409, 'RESERVATION_BALANCE_MISMATCH', 'Saldo reservasi inventory tidak konsisten');
    }
    await records.update(balance, { reserved: Math.max(0, reserved).toFixed(3) }, { transaction });
    await records.update(reservation, { status: 'checkout', saleId }, { transaction });
    const result = await consumeFromLocation({
      itemType: 'product',
      itemId,
      locationId: location.id,
      quantity,
      serialNumbers: serialNumbers ?? []
    }, event, transaction);
    return { ...result, locationId: location.id };
  }

  async function syncLegacyStock(itemType, itemId, transaction) {
    const rows = await dataRepository.syncLegacyStockInventoryBalanceFindAll(keyFor, itemType, itemId, transaction);
    const quantity = rows.reduce((sum, row) => sum + Number(row.onHand), 0);
    const weightedValue = rows.reduce((sum, row) => sum + Number(row.onHand) * Number(row.averageCost), 0);
    const average = quantity ? (weightedValue / quantity).toFixed(2) : '0.00';
    const Model = dataRepository.itemModel(itemType);
    const item = await dataRepository.syncLegacyStockModelFindByPk(Model, itemId, transaction);
    if (item) {
      await records.update(item, itemType === 'product'
        ? { stock: Math.round(quantity), costPrice: average }
        : { stock: quantity.toFixed(3), unitCost: average }, { transaction });
    }
  }

  async function createEvent({ eventType, reference = null, notes = null, actorId = null, occurredAt }, transaction) {
    return dataRepository.createEventInventoryEventCreate(eventType, reference, notes, actorId, occurredAt, transaction);
  }

  async function movement({ eventId, itemType, itemId, locationId, lotId = null, serialId = null, quantityDelta, unitCost }, transaction) {
    const quantity = Number(quantityDelta);
    const value = Math.round(quantity * Number(unitCost) * 100) / 100;
    return dataRepository.movementInventoryMovementCreate(eventId, keyFor, itemType, itemId, locationId, lotId, serialId, quantity, unitCost, value, transaction);
  }

  async function postInventoryValueChange(event, transaction) {
    const movements = await dataRepository.postInventoryValueChangeInventoryMovementFindAll(event, transaction);
    const valueCents = movements.reduce((sum, row) => sum + Math.round(Number(row.valueDelta) * 100), 0);
    if (!valueCents) return null;
    return accountingPoster({
      eventId: event.id,
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      actorId: event.actorId,
      valueDelta: (valueCents / 100).toFixed(2)
    }, transaction);
  }

  async function receiveIntoLocation(input, event, transaction) {
    const { itemType, itemId, locationId, quantity, unitCost } = input;
    const item = await getItem(itemType, itemId, transaction, true);
    await getLocation(locationId, transaction, true);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(Number(unitCost)) || Number(unitCost) < 0) {
      throw new AppError(400, 'INVALID_RECEIPT_LINE', 'Jumlah dan biaya penerimaan tidak valid');
    }
    const trackingMode = item.trackingMode ?? 'none';
    const serialNumbers = input.serialNumbers ?? [];
    if (trackingMode === 'batch_expiry' && (!input.lotNumber?.trim() || !input.expiryDate)) {
      throw new AppError(400, 'BATCH_REQUIRED', 'Nomor batch dan tanggal kedaluwarsa wajib untuk barang batch');
    }
    if (trackingMode === 'serial_number') {
      if (!Number.isInteger(qty) || serialNumbers.length !== qty ||
          serialNumbers.some((serial) => typeof serial !== 'string' || !serial.trim()) ||
          new Set(serialNumbers.map((serial) => serial.trim())).size !== serialNumbers.length) {
        throw new AppError(400, 'SERIALS_REQUIRED', 'Jumlah nomor seri unik harus sama dengan jumlah barang');
      }
    } else if (serialNumbers.length) {
      throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
    }
    const balance = await getBalance(itemType, itemId, locationId, transaction, true);
    const oldQty = Number(balance.onHand);
    const newQty = oldQty + qty;
    const oldValue = oldQty * Number(balance.averageCost);
    const newAverage = newQty ? ((oldValue + qty * Number(unitCost)) / newQty).toFixed(4) : Number(unitCost).toFixed(4);
    const lot = await dataRepository.receiveIntoLocationInventoryLotCreate(keyFor, itemType, itemId, locationId, input, event, qty, unitCost, transaction);
    await records.update(balance, { onHand: newQty.toFixed(3), averageCost: newAverage }, { transaction });
    const serialRows = input.existingSerialRows ?? (serialNumbers.length
      ? await dataRepository.receiveIntoLocationInventorySerialBulkCreate(serialNumbers, keyFor, itemType, itemId, locationId, lot, transaction)
      : []);
    if (input.existingSerialRows) {
      for (const serial of serialRows) {
        await records.update(serial, { locationId, lotId: lot.id, status: 'available' }, { transaction });
      }
    }
    if (serialRows.length) {
      for (const serial of serialRows) {
        await movement({
          eventId: event.id, itemType, itemId, locationId, lotId: lot.id,
          serialId: serial.id, quantityDelta: 1, unitCost: Number(unitCost)
        }, transaction);
      }
    } else {
      await movement({
        eventId: event.id, itemType, itemId, locationId, lotId: lot.id,
        quantityDelta: qty, unitCost: Number(unitCost)
      }, transaction);
    }
    await syncLegacyStock(itemType, itemId, transaction);
    return { lot, balance, quantity: qty, unitCost: newAverage };
  }

  async function consumeFromLocation(input, event, transaction) {
    const { itemType, itemId, locationId } = input;
    const item = await getItem(itemType, itemId, transaction, true);
    await getLocation(locationId, transaction, true);
    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new AppError(400, 'INVALID_QUANTITY', 'Jumlah harus lebih dari nol');
    const balance = await getBalance(itemType, itemId, locationId, transaction, true);
    if (Number(balance.onHand) - Number(balance.reserved) < quantity) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', `Stok ${item.name} tidak mencukupi di lokasi ini`);
    }
    const trackingMode = item.trackingMode ?? 'none';
    const blockHeldInventory = ['sale', 'transfer'].includes(event.eventType);
    const serialNumbers = input.serialNumbers ?? [];
    let serialRows = [];
    if (trackingMode === 'serial_number') {
      if (!Number.isInteger(quantity) || serialNumbers.length !== quantity) {
        throw new AppError(400, 'SERIALS_REQUIRED', 'Pilih satu nomor seri untuk setiap unit');
      }
      serialRows = await dataRepository.consumeFromLocationInventorySerialFindAll(keyFor, itemType, itemId, locationId, serialNumbers, transaction);
      if (serialRows.length !== quantity) throw new AppError(409, 'SERIAL_UNAVAILABLE', 'Satu atau lebih nomor seri tidak tersedia di lokasi');
      if (blockHeldInventory && serialRows.some((serial) => serial.isOnHold)) {
        throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri ditahan dan tidak dapat dijual atau dipindahkan');
      }
      const serialLotIds = serialRows.map((serial) => serial.lotId).filter(Boolean);
      if (blockHeldInventory && serialLotIds.length && await dataRepository.consumeFromLocationInventoryLotFindOne(serialLotIds, transaction)) {
        throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Lot nomor seri ditahan dan tidak dapat dijual atau dipindahkan');
      }
    } else if (serialNumbers.length) {
      throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya berlaku untuk barang serial');
    }

    const allLots = await dataRepository.consumeFromLocationInventoryLotFindAll(keyFor, itemType, itemId, locationId, transaction);
    const recalledLots = blockHeldInventory ? allLots.filter((lot) => lot.isOnHold) : [];
    const lots = blockHeldInventory ? allLots.filter((lot) => !lot.isOnHold) : allLots;
    let remaining = quantity;
    const allocations = [];
    if (trackingMode === 'serial_number') {
      for (const serial of serialRows) {
        const lot = lots.find((candidate) => candidate.id === serial.lotId);
        if (!lot || Number(lot.onHand) < 1) throw new AppError(409, 'SERIAL_STOCK_MISMATCH', 'Nomor seri tidak cocok dengan saldo lot');
        allocations.push({ lot, quantity: 1, serial });
      }
    } else {
      for (const lot of lots) {
        if (trackingMode === 'batch_expiry' && !input.allowExpired &&
            lot.expiryDate && lot.expiryDate < new Date().toISOString().slice(0, 10)) continue;
        const picked = Math.min(remaining, Number(lot.onHand));
        if (picked <= 0) continue;
        allocations.push({ lot, quantity: picked, serial: null });
        remaining -= picked;
        if (remaining <= 0.000001) break;
      }
      if (remaining > 0.000001) {
        const recalledQuantity = recalledLots.reduce((sum, lot) => sum + Number(lot.onHand), 0);
        if (recalledQuantity >= remaining - 0.000001) {
          throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Stok yang tersedia ditahan untuk recall dan tidak dapat digunakan');
        }
        throw new AppError(409, 'LOT_STOCK_MISMATCH', 'Saldo lot tidak mencukupi untuk memenuhi saldo gudang');
      }
    }
    const unitCost = Number(balance.averageCost);
    const value = quantity * unitCost;
    for (const allocation of allocations) {
      await records.update(allocation.lot, { onHand: (Number(allocation.lot.onHand) - allocation.quantity).toFixed(3) }, { transaction });
      if (allocation.serial) {
        const status = ['writeoff', 'stocktake', 'adjustment'].includes(event.eventType)
          ? 'written_off'
          : 'sold';
        await records.update(allocation.serial, { status }, { transaction });
      }
      await movement({
        eventId: event.id, itemType, itemId, locationId,
        lotId: allocation.lot.id, serialId: allocation.serial?.id ?? null,
        quantityDelta: -allocation.quantity, unitCost
      }, transaction);
    }
    await records.update(balance, { onHand: (Number(balance.onHand) - quantity).toFixed(3) }, { transaction });
    await syncLegacyStock(itemType, itemId, transaction);
    return { balance, unitCost, value: Math.round(value * 100) / 100, allocations };
  }

  async function listWarehouses(branchIds = null) {
    return dataRepository.listWarehousesInventoryWarehouseFindAll(branchIds);
  }

  async function listPosWarehouses(user) {
    let where = { active: true };
    if (user.role !== 'admin') {
      const assignments = await dataRepository.listPosWarehousesUserBranchAccessFindAll(user);
      where.branchId = dataRepository.listPosWarehousesCondition(assignments);
    }
    return dataRepository.listPosWarehousesInventoryWarehouseFindAll(where);
  }

  async function posAvailability(warehouseId, productIds) {
    if (!productIds.length) return new Map();
    const { location } = await defaultLocation(null, warehouseId);
    const [balances, products, heldLots, heldSerials] = await Promise.all(dataRepository.posAvailabilityCondition(productIds, location, sqlRepository));
    const availability = new Map(productIds.map((productId) => [productId, 0]));
    for (const balance of balances) {
      availability.set(
        balance.productId,
        (availability.get(balance.productId) ?? 0) + Number(balance.onHand) - Number(balance.reserved)
      );
    }
    const trackingModes = new Map(products.map((product) => [product.id, product.trackingMode]));
    const heldLotQuantity = new Map();
    for (const lot of heldLots) {
      heldLotQuantity.set(lot.productId, (heldLotQuantity.get(lot.productId) ?? 0) + Number(lot.onHand));
    }
    const heldSerialQuantity = new Map(heldSerials.map((row) => [row.productId, Number(row.quantity)]));
    for (const productId of productIds) {
      const held = trackingModes.get(productId) === 'serial_number'
        ? heldSerialQuantity.get(productId) ?? 0
        : heldLotQuantity.get(productId) ?? 0;
      availability.set(productId, Math.max(0, (availability.get(productId) ?? 0) - held));
    }
    return availability;
  }

  async function reorderAlerts({ page = 1, limit = 20, search = '', warehouseId } = {}, branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return { data: [], pagination: { page, limit, total: 0 } };
    if (warehouseId) await assertWarehouseAccess(warehouseId, branchIds);
    const warehouseFilter = `${warehouseId ? 'AND w.id = :warehouseId' : ''}${Array.isArray(branchIds) ? ' AND w.branch_id IN (:branchIds)' : ''}`;
    const settingJoin = warehouseId
      ? `LEFT JOIN inventory_reorder_settings rs
           ON rs.warehouse_id = :warehouseId
          AND rs.item_type = c.item_type
          AND COALESCE(rs.product_id, rs.raw_material_id) = c.item_id`
      : '';
    const reorderPointExpression = warehouseId
      ? 'COALESCE(rs.reorder_point, c.default_reorder_point)'
      : 'c.default_reorder_point';
    const reorderQuantityExpression = warehouseId
      ? 'COALESCE(rs.reorder_quantity, COALESCE(rs.reorder_point, c.default_reorder_point))'
      : 'c.default_reorder_point';
    const searchFilter = search ? 'AND (c.sku ILIKE :search OR c.name ILIKE :search)' : '';
    const replacements = {
      limit,
      offset: (page - 1) * limit,
      ...(warehouseId ? { warehouseId } : {}),
      ...(Array.isArray(branchIds) ? { branchIds } : {}),
      ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
    };
    const rows = await sqlRepository.offset([warehouseFilter, reorderPointExpression, reorderQuantityExpression, settingJoin, searchFilter], replacements);
    return {
      data: rows.map((row) => ({
        ...row,
        available: Number(row.available),
        reorderPoint: Number(row.reorderPoint),
        suggestedQuantity: Number(row.suggestedQuantity)
      })),
      pagination: { page, limit, total: Number(rows[0]?.totalCount ?? 0) }
    };
  }

  async function reportInventory({
    from,
    to,
    page = 1,
    limit = 20,
    search = '',
    warehouseId,
    branchIds = null,
    deadStockDays = 90
  }) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return { from, to, summary: { totalItems: 0, totalValue: '0.00', totalCostOfGoodsSold: '0.00', averageInventoryValue: '0.00', inventoryTurnoverRatio: 0, deadStockValue: '0.00', deadStockItems: 0 }, data: [], pagination: { page, limit, total: 0 } };
    if (warehouseId) await assertWarehouseAccess(warehouseId, branchIds);
    const warehouseFilter = `${warehouseId ? 'AND w.id = :warehouseId' : ''}${Array.isArray(branchIds) ? ' AND w.branch_id IN (:branchIds)' : ''}`;
    const searchFilter = search
      ? 'AND (COALESCE(p.name, rm.name) ILIKE :search OR COALESCE(p.sku, rm.sku) ILIKE :search)'
      : '';
    const rows = await sqlRepository.reportInventory([warehouseFilter, warehouseFilter, searchFilter], {
          start: `${from}T00:00:00.000Z`,
          endExclusive: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86400000).toISOString(),
          toDate: to,
          deadStockDays,
          limit,
          offset: (page - 1) * limit,
          ...(warehouseId ? { warehouseId } : {}),
          ...(Array.isArray(branchIds) ? { branchIds } : {}),
          ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
        });
    const summary = rows[0] ?? {};
    const data = rows.filter((row) => row.itemId !== null).map((row) => ({
      itemType: row.itemType,
      itemId: row.itemId,
      itemName: row.itemName,
      sku: row.sku,
      unit: row.unit,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      locationId: row.locationId,
      locationName: row.locationName,
      openingQuantity: row.openingQuantity,
      openingValue: row.openingValue,
      closingQuantity: row.closingQuantity,
      closingValue: row.closingValue,
      costOfGoodsSold: row.costOfGoodsSold,
      averageInventoryValue: row.averageInventoryValue,
      turnoverRatio: row.turnoverRatio,
      daysSinceLastMovement: Number(row.daysSinceLastMovement),
      lastMovementAt: row.lastMovementAt,
      age0To30Quantity: row.age0To30Quantity,
      age31To90Quantity: row.age31To90Quantity,
      ageOver90Quantity: row.ageOver90Quantity,
      untrackedAgeQuantity: row.untrackedAgeQuantity,
      isDeadStock: row.isDeadStock
    }));
    const averageInventoryValue = Number(summary.summaryAverageInventoryValue ?? 0);
    const totalCostOfGoodsSold = Number(summary.totalCostOfGoodsSold ?? 0);
    return {
      from,
      to,
      deadStockDays,
      summary: {
        totalItems: Number(summary.totalItems ?? 0),
        totalValue: summary.totalValue ?? '0.00',
        totalCostOfGoodsSold: summary.totalCostOfGoodsSold ?? '0.00',
        averageInventoryValue: summary.summaryAverageInventoryValue ?? '0.00',
        turnoverRatio: averageInventoryValue
          ? (totalCostOfGoodsSold / averageInventoryValue).toFixed(2)
          : '0.00',
        deadStockValue: summary.deadStockValue ?? '0.00',
        deadStockItems: Number(summary.deadStockItems ?? 0)
      },
      data,
      pagination: { page, limit, total: Number(summary.totalItems ?? 0) }
    };
  }

  async function getOperationsMetrics(branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return { pendingApprovals: 0, draftStocktakes: 0, expiredLots: 0, expiringLots: 0, inventoryValue: '0.00', measuredAt: new Date() };
    const [metrics] = await sqlRepository.getOperationsMetrics({ branchIds: Array.isArray(branchIds) ? branchIds : null });
    return {
      pendingApprovals: Number(metrics.pendingApprovals),
      draftStocktakes: Number(metrics.draftStocktakes),
      expiredLots: Number(metrics.expiredLots),
      expiringLots: Number(metrics.expiringLots),
      inventoryValue: metrics.inventoryValue,
      measuredAt: metrics.measuredAt
    };
  }

  return {
    async resolveDefaultLocation(transaction) {
      return (await defaultLocation(transaction)).location;
    },

    async listWarehouses(branchIds = null) {
      return listWarehouses(branchIds);
    },

    async listPosWarehouses(user) {
      return listPosWarehouses(user);
    },

    async getPosAvailability(warehouseId, productIds) {
      if (!productIds.length) return new Map();
      return posAvailability(warehouseId, productIds);
    },

    async listReorderAlerts(query, branchIds = null) {
      return reorderAlerts(query, branchIds);
    },

    async reportInventory(query, branchIds = null) {
      return reportInventory({ ...query, branchIds });
    },

    async getOperationsMetrics(branchIds = null) {
      return getOperationsMetrics(branchIds);
    },

    async getReorderSetting({ warehouseId, itemType, itemId }, branchIds = null) {
      await assertWarehouseAccess(warehouseId, branchIds);
      const Model = dataRepository.itemModel(itemType);
      const item = await dataRepository.getReorderSettingModelFindByPk(Model, itemId);
      if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
      const warehouse = await dataRepository.getReorderSettingInventoryWarehouseFindByPk(warehouseId);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      const key = itemType === 'product' ? { productId: itemId } : { rawMaterialId: itemId };
      const setting = await dataRepository.getReorderSettingInventoryReorderSettingFindOne(warehouseId, itemType, key);
      const fallbackPoint = Number(itemType === 'product' ? item.minStock : item.reorderLevel);
      const reorderPoint = Number(setting?.reorderPoint ?? fallbackPoint);
      return {
        warehouseId,
        itemType,
        itemId,
        reorderPoint,
        reorderQuantity: Number(setting?.reorderQuantity ?? reorderPoint),
        customized: Boolean(setting)
      };
    },

    async saveReorderSetting(input, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        await assertWarehouseAccess(input.warehouseId, branchIds, transaction);
        const warehouse = await dataRepository.saveReorderSettingInventoryWarehouseFindByPk(input, transaction);
        if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
        const Model = dataRepository.itemModel(input.itemType);
        const item = await dataRepository.saveReorderSettingModelFindByPk(Model, input, transaction);
        if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
        const key = input.itemType === 'product'
          ? { productId: input.itemId, rawMaterialId: null }
          : { productId: null, rawMaterialId: input.itemId };
        const [setting, created] = await dataRepository.saveReorderSettingInventoryReorderSettingFindOrCreate(input, key, transaction);
        if (!created) {
          await records.update(setting, {
            reorderPoint: input.reorderPoint,
            reorderQuantity: input.reorderQuantity
          }, { transaction });
        }
        return {
          warehouseId: input.warehouseId,
          itemType: input.itemType,
          itemId: input.itemId,
          reorderPoint: Number(input.reorderPoint),
          reorderQuantity: Number(input.reorderQuantity),
          customized: true
        };
      });
    },

    async createWarehouse(input, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        if (Array.isArray(branchIds) && !input.branchId && branchIds.length === 1) input.branchId = branchIds[0];
        if (Array.isArray(branchIds) && (!input.branchId || !branchIds.some((id) => String(id).toLowerCase() === String(input.branchId).toLowerCase()))) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Pilih cabang yang ditugaskan ke akun');
        }
        const branch = input.branchId
          ? await dataRepository.createWarehouseStoreBranchFindOne(input, transaction)
          : await dataRepository.createWarehouseStoreBranchFindOne2(transaction);
        if (!branch) throw new AppError(400, 'INVALID_BRANCH', 'Cabang aktif tidak ditemukan');
        const warehouse = await dataRepository.createWarehouseInventoryWarehouseCreate(input, branch, transaction);
        await dataRepository.createWarehouseInventoryLocationCreate(warehouse, input, transaction);
        return records.reload(warehouse, dataRepository.createWarehouseCondition(transaction));
      });
    },

    async setDefaultWarehouse(warehouseId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        await assertWarehouseAccess(warehouseId, branchIds, transaction);
        const warehouse = await dataRepository.setDefaultWarehouseInventoryWarehouseFindByPk2(warehouseId, transaction);
        if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
        const location = await dataRepository.setDefaultWarehouseInventoryLocationFindOne(warehouseId, transaction);
        if (!location) throw new AppError(409, 'WAREHOUSE_HAS_NO_LOCATION', 'Gudang harus memiliki lokasi aktif');
        await dataRepository.setDefaultWarehouseInventoryWarehouseUpdate(transaction);
        await records.update(warehouse, { isPosDefault: true }, { transaction });
        const [setting] = await dataRepository.setDefaultWarehouseInventorySettingFindOrCreate(warehouseId, transaction);
        await records.update(setting, { defaultWarehouseId: warehouseId }, { transaction });
        return warehouse;
      });
    },

    async createLocation(warehouseId, input, branchIds = null) {
      await assertWarehouseAccess(warehouseId, branchIds);
      const warehouse = await dataRepository.createLocationInventoryWarehouseFindByPk(warehouseId);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      return dataRepository.createLocationInventoryLocationCreate(warehouseId, input);
    },

    async listBalances({ locationId, search = '', page = 1, limit = 20 } = {}, branchIds = null) {
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      const where = dataRepository.listBalancesCondition(locationId, locationIds, search, escaped);
      const result = await dataRepository.listBalancesInventoryBalanceFindAndCountAll(where, limit, page);
      const data = result.rows.map((balance) => {
        const row = balance.get({ plain: true });
        const item = row.product ?? row.rawMaterial;
        return {
          id: row.id,
          itemType: row.itemType,
          itemId: row.productId ?? row.rawMaterialId,
          sku: item?.sku,
          name: item?.name,
          unit: item?.unit,
          trackingMode: item?.trackingMode,
          location: row.location,
          onHand: row.onHand,
          reserved: row.reserved,
          available: (Number(row.onHand) - Number(row.reserved)).toFixed(3),
          averageCost: row.averageCost,
          totalValue: (Number(row.onHand) * Number(row.averageCost)).toFixed(2)
        };
      });
      return { data, pagination: { page, limit, total: result.count } };
    },

    async listMovements({ page = 1, limit = 20, itemId, locationId } = {}, branchIds = null) {
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const where = dataRepository.listMovementsCondition(itemId, locationId, locationIds);
      const result = await dataRepository.listMovementsInventoryMovementFindAndCountAll(where, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async listExpiringLots({ days = 30, page = 1, limit = 20 } = {}, branchIds = null) {
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const today = new Date();
      const to = new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10);
      const result = await dataRepository.listExpiringLotsInventoryLotFindAndCountAll(to, locationIds, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async receive(input, actorId, existingTransaction, branchIds = null) {
      const receiveInTransaction = async (transaction) => {
        const location = input.locationId
          ? await getLocation(input.locationId, transaction, false, branchIds)
          : (await defaultLocation(transaction, null, branchIds)).location;
        const event = await createEvent({
          eventType: input.eventType ?? 'receipt',
          reference: input.reference,
          notes: input.notes,
          actorId,
          occurredAt: input.occurredAt
        }, transaction);
        const results = [];
        for (const line of input.lines) {
          results.push(await receiveIntoLocation({ ...line, locationId: location.id }, event, transaction));
        }
        if (!input.accountingManaged) await postInventoryValueChange(event, transaction);
        return { eventId: event.id, locationId: location.id, lines: results };
      };
      return existingTransaction ? receiveInTransaction(existingTransaction) : transactionManager.run(receiveInTransaction);
    },

    async writeOff(input, actorId, transaction, branchIds = null) {
      const location = input.locationId
        ? await getLocation(input.locationId, transaction, false, branchIds)
        : (await defaultLocation(transaction, null, branchIds)).location;
      const event = await createEvent({
        eventType: 'writeoff',
        reference: input.reference,
        notes: input.notes,
        actorId,
        occurredAt: input.occurredAt
      }, transaction);
      const result = await consumeFromLocation({
        itemType: input.inventoryType,
        itemId: input.productId ?? input.rawMaterialId,
        locationId: location.id,
        quantity: input.quantity,
        serialNumbers: input.serialNumbers ?? [],
        allowExpired: input.reason === 'expired'
      }, event, transaction);
      return {
        eventId: event.id,
        locationId: location.id,
        unitCost: result.unitCost.toFixed(2),
        totalCost: result.value.toFixed(2),
        allocations: result.allocations.map(({ lot, quantity, serial }) => ({
          lotId: lot.id,
          lotNumber: lot.lotNumber,
          quantity,
          unitCost: Number(result.unitCost).toFixed(4),
          serialId: serial?.id ?? null
        }))
      };
    },

    async adjust(input, actorId, existingTransaction, branchIds = null) {
      const adjustInTransaction = async (transaction) => {
        const location = await getLocation(input.locationId, transaction, false, branchIds);
        const event = await createEvent({
          eventType: 'adjustment',
          reference: input.reference,
          notes: input.reason,
          actorId,
          occurredAt: input.occurredAt
        }, transaction);
        const qty = Number(input.quantity);
        if (input.direction === 'in') {
          const item = await getItem(input.itemType, input.itemId, transaction);
          await receiveIntoLocation({
            itemType: input.itemType, itemId: input.itemId, locationId: location.id,
            quantity: qty, unitCost: input.unitCost ?? (input.itemType === 'product' ? item.costPrice : item.unitCost),
            lotNumber: input.lotNumber, expiryDate: input.expiryDate, serialNumbers: input.serialNumbers
          }, event, transaction);
        } else {
          await consumeFromLocation({
            itemType: input.itemType, itemId: input.itemId, locationId: location.id,
            quantity: qty, serialNumbers: input.serialNumbers
          }, event, transaction);
        }
        await postInventoryValueChange(event, transaction);
        return { eventId: event.id };
      };
      return existingTransaction ? adjustInTransaction(existingTransaction) : transactionManager.run(adjustInTransaction);
    },

    async adjustAtDefault(input, actorId, existingTransaction, branchIds = null) {
      const adjustInTransaction = async (transaction) => {
        const { location } = await defaultLocation(transaction, null, branchIds);
        const event = await createEvent({
          eventType: 'adjustment',
          reference: input.reference,
          notes: input.reason,
          actorId,
          occurredAt: input.occurredAt
        }, transaction);
        const quantity = Math.abs(Number(input.adjustment));
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new AppError(400, 'INVALID_QUANTITY', 'Penyesuaian stok tidak valid');
        }
        if (Number(input.adjustment) > 0) {
          const item = await getItem(input.itemType, input.itemId, transaction);
          await receiveIntoLocation({
            itemType: input.itemType,
            itemId: input.itemId,
            locationId: location.id,
            quantity,
            unitCost: input.unitCost ?? (input.itemType === 'product' ? item.costPrice : item.unitCost),
            lotNumber: input.lotNumber,
            expiryDate: input.expiryDate,
            serialNumbers: input.serialNumbers
          }, event, transaction);
        } else {
          await consumeFromLocation({
            itemType: input.itemType,
            itemId: input.itemId,
            locationId: location.id,
            quantity,
            serialNumbers: input.serialNumbers
          }, event, transaction);
        }
        await postInventoryValueChange(event, transaction);
        return { eventId: event.id };
      };
      return existingTransaction ? adjustInTransaction(existingTransaction) : transactionManager.run(adjustInTransaction);
    },

    async transfer(input, actorId, existingTransaction, branchIds = null) {
      const transferInTransaction = async (transaction) => {
        if (input.fromLocationId === input.toLocationId) throw new AppError(400, 'INVALID_TRANSFER', 'Lokasi asal dan tujuan harus berbeda');
        const from = await getLocation(input.fromLocationId, transaction, false, branchIds);
        const to = await getLocation(input.toLocationId, transaction, false, branchIds);
        if (from.locationType === 'quarantine' && !input.allowQuarantine) {
          throw new AppError(409, 'QUARANTINE_TRANSFER_REQUIRES_QC', 'Stok karantina hanya dapat dipindahkan setelah keputusan QC');
        }
        const event = await createEvent({
          eventType: 'transfer', reference: input.reference, notes: input.notes, actorId
        }, transaction);
        for (const line of input.lines) {
          const { allocations, unitCost } = await consumeFromLocation({
            ...line, locationId: from.id
          }, event, transaction);
          for (const allocation of allocations) {
            await receiveIntoLocation({
              itemType: line.itemType,
              itemId: line.itemId,
              locationId: to.id,
              quantity: allocation.quantity,
              unitCost,
              lotNumber: allocation.lot.lotNumber,
              expiryDate: allocation.lot.expiryDate,
              serialNumbers: allocation.serial ? [allocation.serial.serialNumber] : [],
              existingSerialRows: allocation.serial ? [allocation.serial] : undefined
            }, event, transaction);
          }
        }
        await postInventoryValueChange(event, transaction);
        return { eventId: event.id };
      };
      return existingTransaction ? transferInTransaction(existingTransaction) : transactionManager.run(transferInTransaction);
    },

    async updateTracking(itemType, itemId, trackingMode) {
      return transactionManager.run(async (transaction) => {
        const item = await getItem(itemType, itemId, transaction, true);
        const balances = await dataRepository.updateTrackingInventoryBalanceFindAll(keyFor, itemType, itemId, transaction);
        if (balances.some((balance) => Number(balance.onHand) > 0)) {
          throw new AppError(409, 'TRACKING_CHANGE_REQUIRES_ZERO_STOCK', 'Kosongkan atau transfer stok sebelum mengganti metode pelacakan');
        }
        await records.update(item, { trackingMode }, { transaction });
        return item;
      });
    },

    async listSerials(itemType, itemId, locationId, branchIds = null) {
      await getItem(itemType, itemId);
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return [];
      return dataRepository.listSerialsInventorySerialFindAll(keyFor, itemType, itemId, locationId, locationIds);
    },

    async createStocktake(input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const idempotency = await beginInventoryOperation(
          db,
          transaction,
          'stocktake',
          input.idempotencyKey,
          { ...input, actorId }
        );
        if (idempotency.replay) {
          const previous = await dataRepository.createStocktakeInventoryStocktakeFindByPk(idempotency, transaction);
          if (!previous) throw new AppError(409, 'IDEMPOTENT_OPERATION_RESULT_MISSING', 'Hasil stock opname terdahulu tidak ditemukan');
          return previous;
        }
        const location = await getLocation(input.locationId, transaction, false, branchIds);
        let cycleCountTask = null;
        if (input.cycleCountTaskId) {
          cycleCountTask = await dataRepository.createStocktakeInventoryCycleCountTaskFindByPk(input, transaction);
          if (!cycleCountTask || cycleCountTask.locationId !== location.id ||
              cycleCountTask.status !== 'in_progress') {
            throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID', 'Tugas cycle count harus berjalan dan menggunakan lokasi yang sama');
          }
          const existingStocktake = await dataRepository.createStocktakeInventoryStocktakeFindOne(cycleCountTask, transaction);
          if (existingStocktake) {
            throw new AppError(409, 'CYCLE_COUNT_TASK_ALREADY_LINKED', 'Tugas cycle count sudah memiliki stock opname');
          }
        }
        const stocktake = await dataRepository.createStocktakeInventoryStocktakeCreate(location, cycleCountTask, input, actorId, transaction);
        for (const line of input.lines) {
          const item = await getItem(line.itemType, line.itemId, transaction, true);
          const balance = await getBalance(line.itemType, line.itemId, location.id, transaction, true);
          const count = Number(line.countedQuantity);
          const serialNumbers = line.serialNumbers ?? [];
          let expectedSerialNumbers = [];
          if (item.trackingMode === 'serial_number' &&
              (!Number.isInteger(count) || serialNumbers.length !== count ||
               new Set(serialNumbers).size !== count)) {
            throw new AppError(400, 'STOCKTAKE_SERIAL_MISMATCH', 'Nomor seri hasil hitung harus unik dan sama dengan jumlah fisik');
          }
          if (item.trackingMode === 'serial_number') {
            const existing = await dataRepository.createStocktakeInventorySerialFindAll(keyFor, line, location, transaction);
            expectedSerialNumbers = existing.map((serial) => serial.serialNumber).sort();
            if (expectedSerialNumbers.length !== Number(balance.onHand)) {
              throw new AppError(409, 'SERIAL_STOCK_MISMATCH', 'Jumlah serial tersedia tidak sama dengan saldo barang');
            }
          }
          if (item.trackingMode === 'batch_expiry' && count > Number(balance.onHand) &&
              (!line.lotNumber?.trim() || !line.expiryDate)) {
            throw new AppError(400, 'BATCH_REQUIRED', 'Batch dan kedaluwarsa wajib saat hasil hitung menambah stok batch');
          }
          await dataRepository.createStocktakeInventoryStocktakeLineCreate(stocktake, keyFor, line, balance, count, expectedSerialNumbers, serialNumbers, transaction);
        }
        await completeInventoryOperation(db, transaction, 'stocktake', input.idempotencyKey, stocktake.id);
        return records.reload(stocktake, dataRepository.createStocktakeCondition2(transaction));
      });
    },

    async listStocktakes({ page = 1, limit = 20, locationId } = {}, branchIds = null) {
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const result = await dataRepository.listStocktakesInventoryStocktakeFindAndCountAll(locationId, locationIds, limit, page);
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async postStocktake(id, actorId, existingTransaction) {
      const postInTransaction = async (transaction) => {
        const stocktake = await dataRepository.postInTransactionInventoryStocktakeFindByPk(id, transaction);
        if (!stocktake) throw new AppError(404, 'STOCKTAKE_NOT_FOUND', 'Stock opname tidak ditemukan');
        if (stocktake.status !== 'draft') throw new AppError(409, 'STOCKTAKE_ALREADY_POSTED', 'Stock opname sudah diposting');
        const event = await createEvent({
          eventType: 'stocktake', reference: stocktake.id, notes: stocktake.notes, actorId
        }, transaction);
        for (const line of stocktake.lines) {
          const delta = Number(line.countedQuantity) - Number(line.expectedQuantity);
          const itemId = line.productId ?? line.rawMaterialId;
          const item = await getItem(line.itemType, itemId, transaction, true);
          const addedSerials = line.serialNumbers.filter((serial) => !line.expectedSerialNumbers.includes(serial));
          const missingSerials = line.expectedSerialNumbers.filter((serial) => !line.serialNumbers.includes(serial));
          const serialChanges = item.trackingMode === 'serial_number' &&
            (addedSerials.length > 0 || missingSerials.length > 0);
          if (Math.abs(delta) < 0.0005 && !serialChanges) continue;
          const balance = await getBalance(line.itemType, itemId, stocktake.locationId, transaction, true);
          if (Math.abs(Number(balance.onHand) - Number(line.expectedQuantity)) >= 0.0005) {
            throw new AppError(409, 'STOCKTAKE_STALE', 'Stok berubah setelah stock opname dimulai; buat stock opname baru');
          }
          if (delta > 0) {
            await receiveIntoLocation({
              itemType: line.itemType,
              itemId,
              locationId: stocktake.locationId,
              quantity: delta,
              unitCost: line.unitCost,
              lotNumber: line.lotNumber ?? `COUNT-${stocktake.id.slice(0, 8)}`,
              expiryDate: line.expiryDate,
              serialNumbers: addedSerials
            }, event, transaction);
          } else if (delta < 0) {
            await consumeFromLocation({
              itemType: line.itemType,
              itemId,
              locationId: stocktake.locationId,
              quantity: Math.abs(delta),
              serialNumbers: missingSerials,
              allowExpired: true
            }, event, transaction);
          } else if (serialChanges) {
            if (missingSerials.length) {
              await consumeFromLocation({
                itemType: line.itemType,
                itemId,
                locationId: stocktake.locationId,
                quantity: missingSerials.length,
                serialNumbers: missingSerials,
                allowExpired: true
              }, event, transaction);
            }
            if (addedSerials.length) {
              await receiveIntoLocation({
                itemType: line.itemType,
                itemId,
                locationId: stocktake.locationId,
                quantity: addedSerials.length,
                unitCost: line.unitCost,
                lotNumber: line.lotNumber ?? `COUNT-${stocktake.id.slice(0, 8)}`,
                expiryDate: line.expiryDate,
                serialNumbers: addedSerials
              }, event, transaction);
            }
          }
        }
        await records.update(stocktake, { status: 'posted', postedAt: new Date() }, { transaction });
        if (stocktake.cycleCountTaskId) {
          const task = await dataRepository.postInTransactionInventoryCycleCountTaskFindByPk(stocktake, transaction);
          if (!task || task.status !== 'in_progress') {
            throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID', 'Tugas cycle count tidak lagi berjalan');
          }
          await records.update(task, { status: 'completed' }, { transaction });
        }
        await postInventoryValueChange(event, transaction);
        return stocktake;
      };
      return existingTransaction ? postInTransaction(existingTransaction) : transactionManager.run(postInTransaction);
    },

    async defaultPosWarehouse() {
      return transactionManager.run(async (transaction) => (await defaultLocation(transaction)).warehouse);
    },

    async reservePosSale({ saleId, items, actorId, actorRole, warehouseId }, transaction) {
      const { location, warehouse } = await defaultLocation(transaction, warehouseId);
      if (actorRole) {
        await assertUserCanAccessWarehouse(
          { id: actorId, role: actorRole },
          warehouse.id,
          { transaction }
        );
      }
      const event = await createEvent({
        eventType: 'sale', reference: saleId, notes: 'POS sale stock issue', actorId
      }, transaction);
      const costByItemId = new Map();
      for (const line of items) {
        const result = line.reservationId
          ? await consumeReservationForSale({
              reservationId: line.reservationId,
              saleId,
              itemId: line.productId,
              quantity: line.quantity,
              serialNumbers: line.serialNumbers ?? [],
              actorId,
              warehouseId
            }, event, transaction)
          : await consumeFromLocation({
              itemType: 'product',
              itemId: line.productId,
              locationId: location.id,
              quantity: line.quantity,
              serialNumbers: line.serialNumbers ?? []
            }, event, transaction);
        costByItemId.set(line.productId, result.unitCost);
      }
      return { warehouseId: warehouse.id, locationId: location.id, costByItemId };
    },

    async completePosSale({ saleId }, transaction) {
      const reservations = await dataRepository.completePosSaleInventoryReservationFindAll(saleId, transaction);
      for (const reservation of reservations) {
        await records.update(reservation, { status: 'fulfilled', fulfilledAt: new Date() }, { transaction });
      }
    },

    async restorePosSaleReturn({ returnId, actorId, allocations }, transaction) {
      const event = await createEvent({
        eventType: 'return', reference: returnId, notes: 'POS sale return', actorId
      }, transaction);
      for (const allocation of allocations) {
        const serial = allocation.serialId
          ? await dataRepository.restorePosSaleReturnInventorySerialFindByPk(allocation, transaction)
          : null;
        if (allocation.serialId && (!serial || serial.status !== 'sold')) {
          throw new AppError(409, 'RETURN_SERIAL_UNAVAILABLE', 'Nomor seri tidak lagi berstatus terjual');
        }
        if (serial) {
          await records.update(serial, { status: allocation.restock ? 'available' : 'returned' }, { transaction });
        }
        if (!allocation.restock) continue;

        const lot = allocation.lotId
          ? await dataRepository.restorePosSaleReturnInventoryLotFindByPk(allocation, transaction)
          : null;
        if (!lot || lot.locationId !== allocation.locationId || lot.productId !== allocation.itemId) {
          throw new AppError(409, 'RETURN_LOT_UNAVAILABLE', 'Lot asal untuk barang retur tidak tersedia');
        }
        const balance = await getBalance('product', allocation.itemId, allocation.locationId, transaction, true);
        const quantity = Number(allocation.quantity);
        const oldQuantity = Number(balance.onHand);
        const newQuantity = oldQuantity + quantity;
        const inventoryValue = oldQuantity * Number(balance.averageCost) +
          quantity * Number(allocation.unitCost);
        await records.update(lot, { onHand: (Number(lot.onHand) + quantity).toFixed(3) }, { transaction });
        await records.update(balance, {
          onHand: newQuantity.toFixed(3),
          averageCost: newQuantity ? (inventoryValue / newQuantity).toFixed(4) : '0.0000'
        }, { transaction });
        await movement({
          eventId: event.id,
          itemType: 'product',
          itemId: allocation.itemId,
          locationId: allocation.locationId,
          lotId: lot.id,
          serialId: allocation.serialId ?? null,
          quantityDelta: quantity,
          unitCost: allocation.unitCost
        }, transaction);
        await syncLegacyStock('product', allocation.itemId, transaction);
      }
      return { eventId: event.id };
    },

    async releasePosSale({ saleId, actorId }, transaction) {
      const saleEvent = await dataRepository.releasePosSaleInventoryEventFindOne(saleId, transaction);
      if (!saleEvent) throw new AppError(409, 'SALE_INVENTORY_EVENT_NOT_FOUND', 'Mutasi stok POS tidak ditemukan untuk transaksi ini');
      const saleMovements = await dataRepository.releasePosSaleInventoryMovementFindAll(saleEvent, transaction);
      const event = await createEvent({
        eventType: 'sale_release', reference: saleId, notes: 'POS payment failed; stock released', actorId
      }, transaction);
      for (const stockMovement of saleMovements) {
        const balance = await getBalance('product', stockMovement.productId, stockMovement.locationId, transaction, true);
        const lot = stockMovement.lotId
          ? await dataRepository.releasePosSaleInventoryLotFindByPk(stockMovement, transaction)
          : null;
        if (!lot) throw new AppError(409, 'SALE_RELEASE_LOT_MISSING', 'Lot untuk mutasi POS tidak ditemukan');
        const quantity = Math.abs(Number(stockMovement.quantityDelta));
        await records.update(lot, { onHand: (Number(lot.onHand) + quantity).toFixed(3) }, { transaction });
        await records.update(balance, { onHand: (Number(balance.onHand) + quantity).toFixed(3) }, { transaction });
        if (stockMovement.serialId) {
          const serial = await dataRepository.releasePosSaleInventorySerialFindByPk(stockMovement, transaction);
          if (serial) await records.update(serial, { status: 'available' }, { transaction });
        }
        await movement({
          eventId: event.id, itemType: 'product', itemId: stockMovement.productId, locationId: stockMovement.locationId,
          lotId: lot.id, serialId: stockMovement.serialId, quantityDelta: quantity, unitCost: Number(stockMovement.unitCost)
        }, transaction);
        await syncLegacyStock('product', stockMovement.productId, transaction);
      }
      const reservations = await dataRepository.releasePosSaleInventoryReservationFindAll(saleId, transaction);
      for (const reservation of reservations) {
        const itemId = reservation.productId ?? reservation.rawMaterialId;
        const balance = await getBalance('product', itemId, reservation.locationId, transaction, true);
        await records.update(balance, {
          reserved: (Number(balance.reserved) + Number(reservation.quantity)).toFixed(3)
        }, { transaction });
        for (const serialNumber of reservation.serialNumbers ?? []) {
          const serial = await dataRepository.releasePosSaleInventorySerialFindOne(keyFor, itemId, reservation, serialNumber, transaction);
          if (!serial || serial.status !== 'available') {
            throw new AppError(409, 'RESERVATION_SERIAL_RESTORE_FAILED', 'Serial reservasi gagal dipulihkan setelah pembayaran ditolak');
          }
          await records.update(serial, { status: 'reserved' }, { transaction });
        }
        await records.update(reservation, { status: 'reserved', saleId: null }, { transaction });
      }
    }
  };
}

export const inventoryService = createInventoryService();
