import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  InventoryBalance,
  InventoryEvent,
  InventoryLocation,
  InventoryLot,
  InventoryMovement,
  InventoryReorderSetting,
  InventoryReservation,
  InventorySerial,
  InventorySetting,
  InventoryCycleCountTask,
  InventoryStocktake,
  InventoryStocktakeLine,
  InventoryWarehouse,
  StoreBranch,
  Product,
  RawMaterial,
  UserBranchAccess
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { assertUserCanAccessWarehouse } from './branch-access-service.js';
import { beginInventoryOperation, completeInventoryOperation } from '../utils/inventory-idempotency.js';
import { postInventoryAdjustmentJournal } from './accounting-service.js';

const keyFor = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryService({
  db = sequelize,
  accountingPoster = postInventoryAdjustmentJournal
} = {}) {
  async function getItem(itemType, itemId, transaction, lock = false) {
    const Model = itemType === 'product' ? Product : RawMaterial;
    const item = await Model.findByPk(itemId, {
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
    return item;
  }

  async function getLocation(locationId, transaction, lock = false, branchIds = null) {
    const location = await InventoryLocation.findByPk(locationId, {
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
    const warehouse = location
      ? await InventoryWarehouse.findByPk(location.warehouseId, { transaction })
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
    const warehouse = await InventoryWarehouse.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    assertBranchAccess(warehouse.branchId, branchIds);
  }

  async function branchLocationIds(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const locations = await InventoryLocation.findAll({
      attributes: ['id'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
        where: { branchId: { [Op.in]: branchIds } } }]
    });
    return locations.map(({ id }) => id);
  }

  async function defaultLocation(transaction, warehouseId, branchIds = null) {
    const setting = warehouseId ? null : await InventorySetting.findByPk('default', { transaction });
    const warehouse = warehouseId
      ? await InventoryWarehouse.findByPk(warehouseId, { transaction })
      : Array.isArray(branchIds)
      ? await InventoryWarehouse.findOne({ where: { branchId: { [Op.in]: branchIds }, active: true }, order: [['isPosDefault', 'DESC'], ['name', 'ASC']], transaction })
      : setting
      ? await InventoryWarehouse.findByPk(setting.defaultWarehouseId, { transaction })
      : await InventoryWarehouse.findOne({ where: { isPosDefault: true, active: true }, transaction });
    if (warehouseId && !warehouse?.active) {
      throw new AppError(400, 'INVALID_POS_WAREHOUSE', 'Gudang POS yang dipilih tidak aktif atau tidak ditemukan');
    }
    if (!warehouse?.active) throw new AppError(Array.isArray(branchIds) ? 404 : 500,
      Array.isArray(branchIds) ? 'WAREHOUSE_NOT_FOUND' : 'INVENTORY_CONFIGURATION_ERROR',
      Array.isArray(branchIds) ? 'Tidak ada gudang aktif pada cabang akun' : 'Gudang POS default tidak tersedia');
    assertBranchAccess(warehouse.branchId, branchIds);
    const location = await InventoryLocation.findOne({
      where: { warehouseId: warehouse.id, active: true, locationType: 'storage' },
      order: [['code', 'ASC']],
      transaction
    });
    if (warehouseId && !location) {
      throw new AppError(409, 'POS_WAREHOUSE_UNAVAILABLE', 'Gudang POS yang dipilih tidak memiliki lokasi aktif');
    }
    if (!location) throw new AppError(500, 'INVENTORY_CONFIGURATION_ERROR', 'Lokasi gudang POS default tidak tersedia');
    return { warehouse, location };
  }

  async function getBalance(itemType, itemId, locationId, transaction, lock = false) {
    const [balance] = await InventoryBalance.findOrCreate({
      where: { ...keyFor(itemType, itemId), locationId },
      defaults: {
        ...keyFor(itemType, itemId),
        locationId,
        onHand: '0',
        reserved: '0',
        averageCost: '0'
      },
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (lock) await balance.reload({ transaction, lock: transaction.LOCK.UPDATE });
    return balance;
  }

  async function consumeReservationForSale({
    reservationId, saleId, itemId, quantity, serialNumbers, actorId, warehouseId
  }, event, transaction) {
    const reservation = await InventoryReservation.findByPk(reservationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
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
      const rows = await InventorySerial.findAll({
        where: {
          ...keyFor('product', itemId),
          locationId: location.id,
          status: 'reserved',
          serialNumber: { [Op.in]: reservedSerials }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (rows.length !== reservedSerials.length) throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Serial reservasi tidak tersedia');
      for (const serial of rows) await serial.update({ status: 'available' }, { transaction });
    } else if ((reservation.serialNumbers ?? []).length || (serialNumbers ?? []).length) {
      throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Reservasi ini tidak mendukung nomor seri');
    }
    const balance = await getBalance('product', itemId, location.id, transaction, true);
    const reserved = Number(balance.reserved) - Number(quantity);
    if (reserved < -0.000001) {
      throw new AppError(409, 'RESERVATION_BALANCE_MISMATCH', 'Saldo reservasi inventory tidak konsisten');
    }
    await balance.update({ reserved: Math.max(0, reserved).toFixed(3) }, { transaction });
    await reservation.update({ status: 'checkout', saleId }, { transaction });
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
    const rows = await InventoryBalance.findAll({
      where: keyFor(itemType, itemId),
      attributes: ['onHand', 'averageCost'],
      transaction
    });
    const quantity = rows.reduce((sum, row) => sum + Number(row.onHand), 0);
    const weightedValue = rows.reduce((sum, row) => sum + Number(row.onHand) * Number(row.averageCost), 0);
    const average = quantity ? (weightedValue / quantity).toFixed(2) : '0.00';
    const Model = itemType === 'product' ? Product : RawMaterial;
    const item = await Model.findByPk(itemId, { transaction });
    if (item) {
      await item.update(itemType === 'product'
        ? { stock: Math.round(quantity), costPrice: average }
        : { stock: quantity.toFixed(3), unitCost: average }, { transaction });
    }
  }

  async function createEvent({ eventType, reference = null, notes = null, actorId = null, occurredAt }, transaction) {
    return InventoryEvent.create({
      eventType, reference, notes, actorId, ...(occurredAt ? { occurredAt } : {})
    }, { transaction });
  }

  async function movement({ eventId, itemType, itemId, locationId, lotId = null, serialId = null, quantityDelta, unitCost }, transaction) {
    const quantity = Number(quantityDelta);
    const value = Math.round(quantity * Number(unitCost) * 100) / 100;
    return InventoryMovement.create({
      eventId,
      ...keyFor(itemType, itemId),
      locationId,
      lotId,
      serialId,
      quantityDelta: quantity.toFixed(3),
      unitCost: Number(unitCost).toFixed(4),
      valueDelta: value.toFixed(2)
    }, { transaction });
  }

  async function postInventoryValueChange(event, transaction) {
    const movements = await InventoryMovement.findAll({
      where: { eventId: event.id },
      attributes: ['valueDelta'],
      transaction
    });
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
    const lot = await InventoryLot.create({
      ...keyFor(itemType, itemId),
      locationId,
      lotNumber: input.lotNumber?.trim() || `RCV-${event.id.slice(0, 8).toUpperCase()}`,
      expiryDate: input.expiryDate ?? null,
      receivedQuantity: qty.toFixed(3),
      onHand: qty.toFixed(3),
      unitCost: Number(unitCost).toFixed(4)
    }, { transaction });
    await balance.update({ onHand: newQty.toFixed(3), averageCost: newAverage }, { transaction });
    const serialRows = input.existingSerialRows ?? (serialNumbers.length
      ? await InventorySerial.bulkCreate(serialNumbers.map((serialNumber) => ({
          ...keyFor(itemType, itemId),
          locationId,
          lotId: lot.id,
          serialNumber: serialNumber.trim(),
          status: 'available'
        })), { transaction })
      : []);
    if (input.existingSerialRows) {
      for (const serial of serialRows) {
        await serial.update({ locationId, lotId: lot.id, status: 'available' }, { transaction });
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
      serialRows = await InventorySerial.findAll({
        where: {
          ...keyFor(itemType, itemId),
          locationId,
          status: 'available',
          serialNumber: { [Op.in]: serialNumbers }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (serialRows.length !== quantity) throw new AppError(409, 'SERIAL_UNAVAILABLE', 'Satu atau lebih nomor seri tidak tersedia di lokasi');
      if (blockHeldInventory && serialRows.some((serial) => serial.isOnHold)) {
        throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri ditahan dan tidak dapat dijual atau dipindahkan');
      }
      const serialLotIds = serialRows.map((serial) => serial.lotId).filter(Boolean);
      if (blockHeldInventory && serialLotIds.length && await InventoryLot.findOne({
        where: { id: { [Op.in]: serialLotIds }, isOnHold: true },
        transaction,
        lock: transaction.LOCK.UPDATE
      })) {
        throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Lot nomor seri ditahan dan tidak dapat dijual atau dipindahkan');
      }
    } else if (serialNumbers.length) {
      throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya berlaku untuk barang serial');
    }

    const allLots = await InventoryLot.findAll({
      where: { ...keyFor(itemType, itemId), locationId, onHand: { [Op.gt]: 0 } },
      order: [
        [sequelize.literal('CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END'), 'ASC'],
        ['expiryDate', 'ASC'],
        ['receivedAt', 'ASC']
      ],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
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
      await allocation.lot.update({ onHand: (Number(allocation.lot.onHand) - allocation.quantity).toFixed(3) }, { transaction });
      if (allocation.serial) {
        const status = ['writeoff', 'stocktake', 'adjustment'].includes(event.eventType)
          ? 'written_off'
          : 'sold';
        await allocation.serial.update({ status }, { transaction });
      }
      await movement({
        eventId: event.id, itemType, itemId, locationId,
        lotId: allocation.lot.id, serialId: allocation.serial?.id ?? null,
        quantityDelta: -allocation.quantity, unitCost
      }, transaction);
    }
    await balance.update({ onHand: (Number(balance.onHand) - quantity).toFixed(3) }, { transaction });
    await syncLegacyStock(itemType, itemId, transaction);
    return { balance, unitCost, value: Math.round(value * 100) / 100, allocations };
  }

  async function listWarehouses(branchIds = null) {
    return InventoryWarehouse.findAll({
      ...(Array.isArray(branchIds) ? { where: { branchId: { [Op.in]: branchIds } } } : {}),
      include: [
        { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name', 'active'] },
        { model: InventoryLocation, as: 'locations', where: { active: true }, required: false }
      ],
      order: [['name', 'ASC'], [{ model: InventoryLocation, as: 'locations' }, 'code', 'ASC']]
    });
  }

  async function listPosWarehouses(user) {
    let where = { active: true };
    if (user.role !== 'admin') {
      const assignments = await UserBranchAccess.findAll({
        where: { userId: user.id },
        attributes: ['branchId']
      });
      where.branchId = { [Op.in]: assignments.map((assignment) => assignment.branchId) };
    }
    return InventoryWarehouse.findAll({
      where,
      include: [
        { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'], where: { active: true }, required: true },
        { model: InventoryLocation, as: 'locations', where: { active: true }, required: true }
      ],
      order: [['name', 'ASC'], [{ model: InventoryLocation, as: 'locations' }, 'code', 'ASC']]
    });
  }

  async function posAvailability(warehouseId, productIds) {
    if (!productIds.length) return new Map();
    const { location } = await defaultLocation(null, warehouseId);
    const [balances, products, heldLots, heldSerials] = await Promise.all([
      InventoryBalance.findAll({
        where: {
          itemType: 'product',
          productId: { [Op.in]: productIds },
          locationId: location.id
        },
        attributes: ['productId', 'onHand', 'reserved']
      }),
      Product.findAll({
        where: { id: { [Op.in]: productIds } },
        attributes: ['id', 'trackingMode']
      }),
      InventoryLot.findAll({
        where: {
          itemType: 'product',
          productId: { [Op.in]: productIds },
          locationId: location.id,
          onHand: { [Op.gt]: 0 },
          isOnHold: true
        },
        attributes: ['productId', 'onHand']
      }),
      db.query(
        `SELECT s.product_id AS "productId", COUNT(*)::numeric AS quantity
         FROM inventory_serials s
         LEFT JOIN inventory_lots l ON l.id = s.lot_id
         WHERE s.product_id IN (:productIds)
           AND s.location_id = :locationId
           AND s.status = 'available'
           AND (s.is_on_hold OR COALESCE(l.is_on_hold, false))
         GROUP BY s.product_id`,
        { replacements: { productIds, locationId: location.id }, type: QueryTypes.SELECT }
      )
    ]);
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
    const rows = await db.query(
      `WITH catalog AS (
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
         WHERE true ${warehouseFilter}
         GROUP BY b.item_type, COALESCE(b.product_id, b.raw_material_id), w.id
       ), stock AS (
         SELECT item_type, item_id, SUM(available)::numeric AS available
         FROM stock_by_warehouse
         GROUP BY item_type, item_id
       ), thresholds AS (
         SELECT c.item_type, c.item_id, c.sku, c.name, c.unit,
                COALESCE(s.available, 0)::numeric AS available,
                ${reorderPointExpression}::numeric AS reorder_point,
                ${reorderQuantityExpression}::numeric AS reorder_quantity
         FROM catalog c
         LEFT JOIN stock s ON s.item_type = c.item_type AND s.item_id = c.item_id
         ${settingJoin}
       )
       SELECT c.item_type AS "itemType", c.item_id AS "itemId", c.sku, c.name, c.unit,
              c.available,
              c.reorder_point AS "reorderPoint",
              GREATEST(c.reorder_quantity - c.available, 0)::numeric AS "suggestedQuantity",
              COUNT(*) OVER()::integer AS "totalCount"
       FROM thresholds c
       WHERE c.reorder_point > 0
         AND c.available <= c.reorder_point
         ${searchFilter}
       ORDER BY c.sku, c.item_type, c.item_id
       LIMIT :limit OFFSET :offset`,
      { replacements, type: QueryTypes.SELECT }
    );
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
    const rows = await db.query(
      `WITH movement_totals AS (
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
           ${warehouseFilter}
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
           ${warehouseFilter}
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
           ${searchFilter}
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
       ORDER BY page_rows."itemName", page_rows.sku, page_rows."warehouseName", page_rows."locationName"`,
      {
        replacements: {
          start: `${from}T00:00:00.000Z`,
          endExclusive: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86400000).toISOString(),
          toDate: to,
          deadStockDays,
          limit,
          offset: (page - 1) * limit,
          ...(warehouseId ? { warehouseId } : {}),
          ...(Array.isArray(branchIds) ? { branchIds } : {}),
          ...(search ? { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` } : {})
        },
        type: QueryTypes.SELECT
      }
    );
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
    const [metrics] = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM inventory_approvals a WHERE a.status = 'pending' AND (:branchIds::uuid[] IS NULL OR a.branch_id = ANY(:branchIds::uuid[])))::integer AS "pendingApprovals",
         (SELECT COUNT(*) FROM inventory_stocktakes st JOIN inventory_locations sl ON sl.id = st.location_id JOIN inventory_warehouses sw ON sw.id = sl.warehouse_id WHERE st.status = 'draft' AND (:branchIds::uuid[] IS NULL OR sw.branch_id = ANY(:branchIds::uuid[])))::integer AS "draftStocktakes",
         (SELECT COUNT(*) FROM inventory_lots lot
           JOIN inventory_locations ll ON ll.id = lot.location_id JOIN inventory_warehouses lw ON lw.id = ll.warehouse_id
           WHERE lot.on_hand > 0 AND lot.expiry_date < CURRENT_DATE AND (:branchIds::uuid[] IS NULL OR lw.branch_id = ANY(:branchIds::uuid[])))::integer AS "expiredLots",
         (SELECT COUNT(*) FROM inventory_lots lot
           JOIN inventory_locations ll ON ll.id = lot.location_id JOIN inventory_warehouses lw ON lw.id = ll.warehouse_id
           WHERE lot.on_hand > 0 AND lot.expiry_date >= CURRENT_DATE
             AND lot.expiry_date < CURRENT_DATE + INTERVAL '30 days' AND (:branchIds::uuid[] IS NULL OR lw.branch_id = ANY(:branchIds::uuid[])))::integer AS "expiringLots",
         COALESCE((SELECT SUM(b.on_hand * b.average_cost) FROM inventory_balances b JOIN inventory_locations bl ON bl.id = b.location_id JOIN inventory_warehouses bw ON bw.id = bl.warehouse_id WHERE (:branchIds::uuid[] IS NULL OR bw.branch_id = ANY(:branchIds::uuid[]))), 0)::numeric AS "inventoryValue",
         NOW() AS "measuredAt"`,
      { replacements: { branchIds: Array.isArray(branchIds) ? `{${branchIds.join(',')}}` : null }, type: QueryTypes.SELECT }
    );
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
      const Model = itemType === 'product' ? Product : RawMaterial;
      const item = await Model.findByPk(itemId);
      if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
      const warehouse = await InventoryWarehouse.findByPk(warehouseId);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      const key = itemType === 'product' ? { productId: itemId } : { rawMaterialId: itemId };
      const setting = await InventoryReorderSetting.findOne({
        where: { warehouseId, itemType, ...key }
      });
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
      return db.transaction(async (transaction) => {
        await assertWarehouseAccess(input.warehouseId, branchIds, transaction);
        const warehouse = await InventoryWarehouse.findByPk(input.warehouseId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
        const Model = input.itemType === 'product' ? Product : RawMaterial;
        const item = await Model.findByPk(input.itemId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!item || !item.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Barang tidak ditemukan atau nonaktif');
        const key = input.itemType === 'product'
          ? { productId: input.itemId, rawMaterialId: null }
          : { productId: null, rawMaterialId: input.itemId };
        const [setting, created] = await InventoryReorderSetting.findOrCreate({
          where: { warehouseId: input.warehouseId, itemType: input.itemType, ...key },
          defaults: {
            warehouseId: input.warehouseId,
            itemType: input.itemType,
            ...key,
            reorderPoint: input.reorderPoint,
            reorderQuantity: input.reorderQuantity
          },
          transaction
        });
        if (!created) {
          await setting.update({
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
      return db.transaction(async (transaction) => {
        if (Array.isArray(branchIds) && !input.branchId && branchIds.length === 1) input.branchId = branchIds[0];
        if (Array.isArray(branchIds) && (!input.branchId || !branchIds.some((id) => String(id).toLowerCase() === String(input.branchId).toLowerCase()))) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Pilih cabang yang ditugaskan ke akun');
        }
        const branch = input.branchId
          ? await StoreBranch.findOne({
              where: { id: input.branchId, active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            })
          : await StoreBranch.findOne({
              where: { code: 'MAIN', active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
        if (!branch) throw new AppError(400, 'INVALID_BRANCH', 'Cabang aktif tidak ditemukan');
        const warehouse = await InventoryWarehouse.create({
          code: input.code,
          name: input.name,
          branchId: branch.id,
          isPosDefault: false
        }, { transaction });
        await InventoryLocation.create({
          warehouseId: warehouse.id,
          code: 'MAIN',
          name: input.locationName || 'Lokasi Utama'
        }, { transaction });
        return warehouse.reload({
          include: [
            { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'] },
            { model: InventoryLocation, as: 'locations' }
          ],
          transaction
        });
      });
    },

    async setDefaultWarehouse(warehouseId, branchIds = null) {
      return db.transaction(async (transaction) => {
        await assertWarehouseAccess(warehouseId, branchIds, transaction);
        const warehouse = await InventoryWarehouse.findByPk(warehouseId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
        const location = await InventoryLocation.findOne({
          where: { warehouseId, active: true, locationType: 'storage' },
          transaction
        });
        if (!location) throw new AppError(409, 'WAREHOUSE_HAS_NO_LOCATION', 'Gudang harus memiliki lokasi aktif');
        await InventoryWarehouse.update({ isPosDefault: false }, { where: { isPosDefault: true }, transaction });
        await warehouse.update({ isPosDefault: true }, { transaction });
        const [setting] = await InventorySetting.findOrCreate({
          where: { id: 'default' },
          defaults: { defaultWarehouseId: warehouseId },
          transaction
        });
        await setting.update({ defaultWarehouseId: warehouseId }, { transaction });
        return warehouse;
      });
    },

    async createLocation(warehouseId, input, branchIds = null) {
      await assertWarehouseAccess(warehouseId, branchIds);
      const warehouse = await InventoryWarehouse.findByPk(warehouseId);
      if (!warehouse?.active) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      return InventoryLocation.create({ warehouseId, ...input });
    },

    async listBalances({ locationId, search = '', page = 1, limit = 20 } = {}, branchIds = null) {
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      const where = {
        ...(locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {}),
        ...(search ? {
          [Op.or]: [
            { '$product.sku$': { [Op.iLike]: `%${escaped}%` } },
            { '$product.name$': { [Op.iLike]: `%${escaped}%` } },
            { '$rawMaterial.sku$': { [Op.iLike]: `%${escaped}%` } },
            { '$rawMaterial.name$': { [Op.iLike]: `%${escaped}%` } }
          ]
        } : {})
      };
      const result = await InventoryBalance.findAndCountAll({
        where,
        include: [
          { model: Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false },
          { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false },
          { model: InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'] }
        ],
        order: [['itemType', 'ASC'], ['locationId', 'ASC'], ['productId', 'ASC'], ['rawMaterialId', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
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
      const where = {
        ...(itemId ? { [Op.or]: [{ productId: itemId }, { rawMaterialId: itemId }] } : {}),
        ...(locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {})
      };
      const result = await InventoryMovement.findAndCountAll({
        where,
        include: [
          { model: InventoryEvent, as: 'event' },
          { model: Product, as: 'product', attributes: ['name', 'sku'], required: false },
          { model: RawMaterial, as: 'rawMaterial', attributes: ['name', 'sku'], required: false },
          { model: InventoryLocation, as: 'location', attributes: ['name', 'code'] }
        ],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async listExpiringLots({ days = 30, page = 1, limit = 20 } = {}, branchIds = null) {
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const today = new Date();
      const to = new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10);
      const result = await InventoryLot.findAndCountAll({
        where: { expiryDate: { [Op.ne]: null, [Op.lte]: to }, onHand: { [Op.gt]: 0 }, ...(locationIds ? { locationId: { [Op.in]: locationIds } } : {}) },
        include: [
          { model: Product, as: 'product', attributes: ['name', 'sku'], required: false },
          { model: RawMaterial, as: 'rawMaterial', attributes: ['name', 'sku'], required: false },
          { model: InventoryLocation, as: 'location', attributes: ['name', 'code'] }
        ],
        order: [['expiryDate', 'ASC'], ['lotNumber', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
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
      return existingTransaction ? receiveInTransaction(existingTransaction) : db.transaction(receiveInTransaction);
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
      return existingTransaction ? adjustInTransaction(existingTransaction) : db.transaction(adjustInTransaction);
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
      return existingTransaction ? adjustInTransaction(existingTransaction) : db.transaction(adjustInTransaction);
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
      return existingTransaction ? transferInTransaction(existingTransaction) : db.transaction(transferInTransaction);
    },

    async updateTracking(itemType, itemId, trackingMode) {
      return db.transaction(async (transaction) => {
        const item = await getItem(itemType, itemId, transaction, true);
        const balances = await InventoryBalance.findAll({ where: keyFor(itemType, itemId), transaction });
        if (balances.some((balance) => Number(balance.onHand) > 0)) {
          throw new AppError(409, 'TRACKING_CHANGE_REQUIRES_ZERO_STOCK', 'Kosongkan atau transfer stok sebelum mengganti metode pelacakan');
        }
        await item.update({ trackingMode }, { transaction });
        return item;
      });
    },

    async listSerials(itemType, itemId, locationId, branchIds = null) {
      await getItem(itemType, itemId);
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return [];
      return InventorySerial.findAll({
        where: { ...keyFor(itemType, itemId), ...(locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {}), status: 'available' },
        order: [['serialNumber', 'ASC']]
      });
    },

    async createStocktake(input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const idempotency = await beginInventoryOperation(
          db,
          transaction,
          'stocktake',
          input.idempotencyKey,
          { ...input, actorId }
        );
        if (idempotency.replay) {
          const previous = await InventoryStocktake.findByPk(idempotency.entityId, {
            include: [{ model: InventoryStocktakeLine, as: 'lines' }],
            transaction
          });
          if (!previous) throw new AppError(409, 'IDEMPOTENT_OPERATION_RESULT_MISSING', 'Hasil stock opname terdahulu tidak ditemukan');
          return previous;
        }
        const location = await getLocation(input.locationId, transaction, false, branchIds);
        let cycleCountTask = null;
        if (input.cycleCountTaskId) {
          cycleCountTask = await InventoryCycleCountTask.findByPk(input.cycleCountTaskId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!cycleCountTask || cycleCountTask.locationId !== location.id ||
              cycleCountTask.status !== 'in_progress') {
            throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID', 'Tugas cycle count harus berjalan dan menggunakan lokasi yang sama');
          }
          const existingStocktake = await InventoryStocktake.findOne({
            where: { cycleCountTaskId: cycleCountTask.id },
            transaction
          });
          if (existingStocktake) {
            throw new AppError(409, 'CYCLE_COUNT_TASK_ALREADY_LINKED', 'Tugas cycle count sudah memiliki stock opname');
          }
        }
        const stocktake = await InventoryStocktake.create({
          locationId: location.id,
          cycleCountTaskId: cycleCountTask?.id ?? null,
          countDate: input.countDate,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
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
            const existing = await InventorySerial.findAll({
              where: { ...keyFor(line.itemType, line.itemId), locationId: location.id, status: 'available' },
              attributes: ['serialNumber'],
              transaction,
              lock: transaction.LOCK.UPDATE
            });
            expectedSerialNumbers = existing.map((serial) => serial.serialNumber).sort();
            if (expectedSerialNumbers.length !== Number(balance.onHand)) {
              throw new AppError(409, 'SERIAL_STOCK_MISMATCH', 'Jumlah serial tersedia tidak sama dengan saldo barang');
            }
          }
          if (item.trackingMode === 'batch_expiry' && count > Number(balance.onHand) &&
              (!line.lotNumber?.trim() || !line.expiryDate)) {
            throw new AppError(400, 'BATCH_REQUIRED', 'Batch dan kedaluwarsa wajib saat hasil hitung menambah stok batch');
          }
          await InventoryStocktakeLine.create({
            stocktakeId: stocktake.id,
            ...keyFor(line.itemType, line.itemId),
            expectedQuantity: Number(balance.onHand).toFixed(3),
            countedQuantity: count.toFixed(3),
            unitCost: Number(balance.averageCost).toFixed(4),
            lotNumber: line.lotNumber ?? null,
            expiryDate: line.expiryDate ?? null,
            expectedSerialNumbers,
            serialNumbers
          }, { transaction });
        }
        await completeInventoryOperation(db, transaction, 'stocktake', input.idempotencyKey, stocktake.id);
        return stocktake.reload({ include: [{ model: InventoryStocktakeLine, as: 'lines' }], transaction });
      });
    },

    async listStocktakes({ page = 1, limit = 20, locationId } = {}, branchIds = null) {
      if (locationId) await getLocation(locationId, null, false, branchIds);
      const locationIds = await branchLocationIds(branchIds);
      if (locationIds && !locationIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const result = await InventoryStocktake.findAndCountAll({
        where: locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {},
        include: [
          { model: InventoryLocation, as: 'location', attributes: ['name', 'code'] },
          { model: InventoryStocktakeLine, as: 'lines' }
        ],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows, pagination: { page, limit, total: result.count } };
    },

    async postStocktake(id, actorId, existingTransaction) {
      const postInTransaction = async (transaction) => {
        const stocktake = await InventoryStocktake.findByPk(id, {
          include: [{ model: InventoryStocktakeLine, as: 'lines' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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
        await stocktake.update({ status: 'posted', postedAt: new Date() }, { transaction });
        if (stocktake.cycleCountTaskId) {
          const task = await InventoryCycleCountTask.findByPk(stocktake.cycleCountTaskId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!task || task.status !== 'in_progress') {
            throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID', 'Tugas cycle count tidak lagi berjalan');
          }
          await task.update({ status: 'completed' }, { transaction });
        }
        await postInventoryValueChange(event, transaction);
        return stocktake;
      };
      return existingTransaction ? postInTransaction(existingTransaction) : db.transaction(postInTransaction);
    },

    async defaultPosWarehouse() {
      return db.transaction(async (transaction) => (await defaultLocation(transaction)).warehouse);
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
      const reservations = await InventoryReservation.findAll({
        where: { saleId, status: 'checkout' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      for (const reservation of reservations) {
        await reservation.update({ status: 'fulfilled', fulfilledAt: new Date() }, { transaction });
      }
    },

    async restorePosSaleReturn({ returnId, actorId, allocations }, transaction) {
      const event = await createEvent({
        eventType: 'return', reference: returnId, notes: 'POS sale return', actorId
      }, transaction);
      for (const allocation of allocations) {
        const serial = allocation.serialId
          ? await InventorySerial.findByPk(allocation.serialId, { transaction, lock: transaction.LOCK.UPDATE })
          : null;
        if (allocation.serialId && (!serial || serial.status !== 'sold')) {
          throw new AppError(409, 'RETURN_SERIAL_UNAVAILABLE', 'Nomor seri tidak lagi berstatus terjual');
        }
        if (serial) {
          await serial.update({ status: allocation.restock ? 'available' : 'returned' }, { transaction });
        }
        if (!allocation.restock) continue;

        const lot = allocation.lotId
          ? await InventoryLot.findByPk(allocation.lotId, { transaction, lock: transaction.LOCK.UPDATE })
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
        await lot.update({ onHand: (Number(lot.onHand) + quantity).toFixed(3) }, { transaction });
        await balance.update({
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
      const saleEvent = await InventoryEvent.findOne({
        where: { eventType: 'sale', reference: saleId },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (!saleEvent) throw new AppError(409, 'SALE_INVENTORY_EVENT_NOT_FOUND', 'Mutasi stok POS tidak ditemukan untuk transaksi ini');
      const saleMovements = await InventoryMovement.findAll({
        where: { eventId: saleEvent.id, itemType: 'product' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      const event = await createEvent({
        eventType: 'sale_release', reference: saleId, notes: 'POS payment failed; stock released', actorId
      }, transaction);
      for (const stockMovement of saleMovements) {
        const balance = await getBalance('product', stockMovement.productId, stockMovement.locationId, transaction, true);
        const lot = stockMovement.lotId
          ? await InventoryLot.findByPk(stockMovement.lotId, { transaction, lock: transaction.LOCK.UPDATE })
          : null;
        if (!lot) throw new AppError(409, 'SALE_RELEASE_LOT_MISSING', 'Lot untuk mutasi POS tidak ditemukan');
        const quantity = Math.abs(Number(stockMovement.quantityDelta));
        await lot.update({ onHand: (Number(lot.onHand) + quantity).toFixed(3) }, { transaction });
        await balance.update({ onHand: (Number(balance.onHand) + quantity).toFixed(3) }, { transaction });
        if (stockMovement.serialId) {
          const serial = await InventorySerial.findByPk(stockMovement.serialId, { transaction, lock: transaction.LOCK.UPDATE });
          if (serial) await serial.update({ status: 'available' }, { transaction });
        }
        await movement({
          eventId: event.id, itemType: 'product', itemId: stockMovement.productId, locationId: stockMovement.locationId,
          lotId: lot.id, serialId: stockMovement.serialId, quantityDelta: quantity, unitCost: Number(stockMovement.unitCost)
        }, transaction);
        await syncLegacyStock('product', stockMovement.productId, transaction);
      }
      const reservations = await InventoryReservation.findAll({
        where: { saleId, status: 'checkout' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      for (const reservation of reservations) {
        const itemId = reservation.productId ?? reservation.rawMaterialId;
        const balance = await getBalance('product', itemId, reservation.locationId, transaction, true);
        await balance.update({
          reserved: (Number(balance.reserved) + Number(reservation.quantity)).toFixed(3)
        }, { transaction });
        for (const serialNumber of reservation.serialNumbers ?? []) {
          const serial = await InventorySerial.findOne({
            where: { ...keyFor('product', itemId), locationId: reservation.locationId, serialNumber },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!serial || serial.status !== 'available') {
            throw new AppError(409, 'RESERVATION_SERIAL_RESTORE_FAILED', 'Serial reservasi gagal dipulihkan setelah pembayaran ditolak');
          }
          await serial.update({ status: 'reserved' }, { transaction });
        }
        await reservation.update({ status: 'reserved', saleId: null }, { transaction });
      }
    }
  };
}

export const inventoryService = createInventoryService();
