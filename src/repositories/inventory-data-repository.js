import { InventoryLocation, InventoryWarehouse, InventorySetting, InventoryBalance, InventoryReservation, InventorySerial, InventoryEvent, InventoryMovement, InventoryLot, StoreBranch, UserBranchAccess, Product, InventoryReorderSetting, RawMaterial, InventoryStocktake, InventoryStocktakeLine, InventoryCycleCountTask } from '../config/models.js';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
/**
 * Sequelize model code of inventory-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryDataRepository {
  getItemModelFindByPk(Model, itemId, transaction, lock) {
    return Model.findByPk(itemId, {
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  getLocationInventoryLocationFindByPk(locationId, transaction, lock) {
    return InventoryLocation.findByPk(locationId, {
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  getLocationInventoryWarehouseFindByPk(location, transaction) {
    return InventoryWarehouse.findByPk(location.warehouseId, { transaction });
  }
  assertWarehouseAccessInventoryWarehouseFindByPk(warehouseId, transaction) {
    return InventoryWarehouse.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
  }
  branchLocationIdsInventoryLocationFindAll(branchIds) {
    return InventoryLocation.findAll({
      attributes: ['id'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
        where: { branchId: { [Op.in]: branchIds } } }]
    });
  }
  defaultLocationInventorySettingFindByPk(transaction) {
    return InventorySetting.findByPk('default', { transaction });
  }
  defaultLocationInventoryWarehouseFindByPk(warehouseId, transaction) {
    return InventoryWarehouse.findByPk(warehouseId, { transaction });
  }
  defaultLocationInventoryWarehouseFindOne(branchIds, transaction) {
    return InventoryWarehouse.findOne({ where: { branchId: { [Op.in]: branchIds }, active: true }, order: [['isPosDefault', 'DESC'], ['name', 'ASC']], transaction });
  }
  defaultLocationInventoryWarehouseFindByPk2(setting, transaction) {
    return InventoryWarehouse.findByPk(setting.defaultWarehouseId, { transaction });
  }
  defaultLocationInventoryWarehouseFindOne2(transaction) {
    return InventoryWarehouse.findOne({ where: { isPosDefault: true, active: true }, transaction });
  }
  defaultLocationInventoryLocationFindOne(warehouse, transaction) {
    return InventoryLocation.findOne({
      where: { warehouseId: warehouse.id, active: true, locationType: 'storage' },
      order: [['code', 'ASC']],
      transaction
    });
  }
  getBalanceInventoryBalanceFindOrCreate(keyFor, itemType, itemId, locationId, transaction, lock) {
    return InventoryBalance.findOrCreate({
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
  }
  consumeReservationForSaleInventoryReservationFindByPk(reservationId, transaction) {
    return InventoryReservation.findByPk(reservationId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  consumeReservationForSaleInventorySerialFindAll(keyFor, itemId, location, reservedSerials, transaction) {
    return InventorySerial.findAll({
        where: {
          ...keyFor('product', itemId),
          locationId: location.id,
          status: 'reserved',
          serialNumber: { [Op.in]: reservedSerials }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  syncLegacyStockInventoryBalanceFindAll(keyFor, itemType, itemId, transaction) {
    return InventoryBalance.findAll({
      where: keyFor(itemType, itemId),
      attributes: ['onHand', 'averageCost'],
      transaction
    });
  }
  syncLegacyStockModelFindByPk(Model, itemId, transaction) {
    return Model.findByPk(itemId, { transaction });
  }
  createEventInventoryEventCreate(eventType, reference, notes, actorId, occurredAt, transaction) {
    return InventoryEvent.create({
      eventType, reference, notes, actorId, ...(occurredAt ? { occurredAt } : {})
    }, { transaction });
  }
  movementInventoryMovementCreate(eventId, keyFor, itemType, itemId, locationId, lotId, serialId, quantity, unitCost, value, transaction) {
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
  postInventoryValueChangeInventoryMovementFindAll(event, transaction) {
    return InventoryMovement.findAll({
      where: { eventId: event.id },
      attributes: ['valueDelta'],
      transaction
    });
  }
  receiveIntoLocationInventoryLotCreate(keyFor, itemType, itemId, locationId, input, event, qty, unitCost, transaction) {
    return InventoryLot.create({
      ...keyFor(itemType, itemId),
      locationId,
      lotNumber: input.lotNumber?.trim() || `RCV-${event.id.slice(0, 8).toUpperCase()}`,
      expiryDate: input.expiryDate ?? null,
      receivedQuantity: qty.toFixed(3),
      onHand: qty.toFixed(3),
      unitCost: Number(unitCost).toFixed(4)
    }, { transaction });
  }
  receiveIntoLocationInventorySerialBulkCreate(serialNumbers, keyFor, itemType, itemId, locationId, lot, transaction) {
    return InventorySerial.bulkCreate(serialNumbers.map((serialNumber) => ({
          ...keyFor(itemType, itemId),
          locationId,
          lotId: lot.id,
          serialNumber: serialNumber.trim(),
          status: 'available'
        })), { transaction });
  }
  consumeFromLocationInventorySerialFindAll(keyFor, itemType, itemId, locationId, serialNumbers, transaction) {
    return InventorySerial.findAll({
        where: {
          ...keyFor(itemType, itemId),
          locationId,
          status: 'available',
          serialNumber: { [Op.in]: serialNumbers }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  consumeFromLocationInventoryLotFindOne(serialLotIds, transaction) {
    return InventoryLot.findOne({
        where: { id: { [Op.in]: serialLotIds }, isOnHold: true },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  consumeFromLocationInventoryLotFindAll(keyFor, itemType, itemId, locationId, transaction) {
    return InventoryLot.findAll({
      where: { ...keyFor(itemType, itemId), locationId, onHand: { [Op.gt]: 0 } },
      order: [
        [sequelize.literal('CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END'), 'ASC'],
        ['expiryDate', 'ASC'],
        ['receivedAt', 'ASC']
      ],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  listWarehousesInventoryWarehouseFindAll(branchIds) {
    return InventoryWarehouse.findAll({
      ...(Array.isArray(branchIds) ? { where: { branchId: { [Op.in]: branchIds } } } : {}),
      include: [
        { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name', 'active'] },
        { model: InventoryLocation, as: 'locations', where: { active: true }, required: false }
      ],
      order: [['name', 'ASC'], [{ model: InventoryLocation, as: 'locations' }, 'code', 'ASC']]
    });
  }
  listPosWarehousesUserBranchAccessFindAll(user) {
    return UserBranchAccess.findAll({
        where: { userId: user.id },
        attributes: ['branchId']
      });
  }
  listPosWarehousesCondition(assignments) {
    return { [Op.in]: assignments.map((assignment) => assignment.branchId) };
  }
  listPosWarehousesInventoryWarehouseFindAll(where) {
    return InventoryWarehouse.findAll({
      where,
      include: [
        { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'], where: { active: true }, required: true },
        { model: InventoryLocation, as: 'locations', where: { active: true }, required: true }
      ],
      order: [['name', 'ASC'], [{ model: InventoryLocation, as: 'locations' }, 'code', 'ASC']]
    });
  }
  posAvailabilityCondition(productIds, location, sqlRepository) {
    return [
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
      sqlRepository.posAvailability({ productIds, locationId: location.id })
    ];
  }
  getReorderSettingModelFindByPk(Model, itemId) {
    return Model.findByPk(itemId);
  }
  getReorderSettingInventoryWarehouseFindByPk(warehouseId) {
    return InventoryWarehouse.findByPk(warehouseId);
  }
  getReorderSettingInventoryReorderSettingFindOne(warehouseId, itemType, key) {
    return InventoryReorderSetting.findOne({
        where: { warehouseId, itemType, ...key }
      });
  }
  saveReorderSettingInventoryWarehouseFindByPk(input, transaction) {
    return InventoryWarehouse.findByPk(input.warehouseId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  saveReorderSettingModelFindByPk(Model, input, transaction) {
    return Model.findByPk(input.itemId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  saveReorderSettingInventoryReorderSettingFindOrCreate(input, key, transaction) {
    return InventoryReorderSetting.findOrCreate({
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
  }
  createWarehouseStoreBranchFindOne(input, transaction) {
    return StoreBranch.findOne({
              where: { id: input.branchId, active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  createWarehouseStoreBranchFindOne2(transaction) {
    return StoreBranch.findOne({
              where: { code: 'MAIN', active: true },
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  createWarehouseInventoryWarehouseCreate(input, branch, transaction) {
    return InventoryWarehouse.create({
          code: input.code,
          name: input.name,
          branchId: branch.id,
          isPosDefault: false
        }, { transaction });
  }
  createWarehouseInventoryLocationCreate(warehouse, input, transaction) {
    return InventoryLocation.create({
          warehouseId: warehouse.id,
          code: 'MAIN',
          name: input.locationName || 'Lokasi Utama'
        }, { transaction });
  }
  createWarehouseCondition(transaction) {
    return {
          include: [
            { model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'] },
            { model: InventoryLocation, as: 'locations' }
          ],
          transaction
        };
  }
  setDefaultWarehouseInventoryWarehouseFindByPk2(warehouseId, transaction) {
    return InventoryWarehouse.findByPk(warehouseId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  setDefaultWarehouseInventoryLocationFindOne(warehouseId, transaction) {
    return InventoryLocation.findOne({
          where: { warehouseId, active: true, locationType: 'storage' },
          transaction
        });
  }
  setDefaultWarehouseInventoryWarehouseUpdate(transaction) {
    return InventoryWarehouse.update({ isPosDefault: false }, { where: { isPosDefault: true }, transaction });
  }
  setDefaultWarehouseInventorySettingFindOrCreate(warehouseId, transaction) {
    return InventorySetting.findOrCreate({
          where: { id: 'default' },
          defaults: { defaultWarehouseId: warehouseId },
          transaction
        });
  }
  createLocationInventoryWarehouseFindByPk(warehouseId) {
    return InventoryWarehouse.findByPk(warehouseId);
  }
  createLocationInventoryLocationCreate(warehouseId, input) {
    return InventoryLocation.create({ warehouseId, ...input });
  }
  listBalancesCondition(locationId, locationIds, search, escaped) {
    return {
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
  }
  listBalancesInventoryBalanceFindAndCountAll(where, limit, page) {
    return InventoryBalance.findAndCountAll({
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
  }
  listMovementsCondition(itemId, locationId, locationIds) {
    return {
        ...(itemId ? { [Op.or]: [{ productId: itemId }, { rawMaterialId: itemId }] } : {}),
        ...(locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {})
      };
  }
  listMovementsInventoryMovementFindAndCountAll(where, limit, page) {
    return InventoryMovement.findAndCountAll({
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
  }
  listExpiringLotsInventoryLotFindAndCountAll(to, locationIds, limit, page) {
    return InventoryLot.findAndCountAll({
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
  }
  updateTrackingInventoryBalanceFindAll(keyFor, itemType, itemId, transaction) {
    return InventoryBalance.findAll({ where: keyFor(itemType, itemId), transaction });
  }
  listSerialsInventorySerialFindAll(keyFor, itemType, itemId, locationId, locationIds) {
    return InventorySerial.findAll({
        where: { ...keyFor(itemType, itemId), ...(locationId ? { locationId } : locationIds ? { locationId: { [Op.in]: locationIds } } : {}), status: 'available' },
        order: [['serialNumber', 'ASC']]
      });
  }
  createStocktakeInventoryStocktakeFindByPk(idempotency, transaction) {
    return InventoryStocktake.findByPk(idempotency.entityId, {
            include: [{ model: InventoryStocktakeLine, as: 'lines' }],
            transaction
          });
  }
  createStocktakeInventoryCycleCountTaskFindByPk(input, transaction) {
    return InventoryCycleCountTask.findByPk(input.cycleCountTaskId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createStocktakeInventoryStocktakeFindOne(cycleCountTask, transaction) {
    return InventoryStocktake.findOne({
            where: { cycleCountTaskId: cycleCountTask.id },
            transaction
          });
  }
  createStocktakeInventoryStocktakeCreate(location, cycleCountTask, input, actorId, transaction) {
    return InventoryStocktake.create({
          locationId: location.id,
          cycleCountTaskId: cycleCountTask?.id ?? null,
          countDate: input.countDate,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
  }
  createStocktakeInventorySerialFindAll(keyFor, line, location, transaction) {
    return InventorySerial.findAll({
              where: { ...keyFor(line.itemType, line.itemId), locationId: location.id, status: 'available' },
              attributes: ['serialNumber'],
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  createStocktakeInventoryStocktakeLineCreate(stocktake, keyFor, line, balance, count, expectedSerialNumbers, serialNumbers, transaction) {
    return InventoryStocktakeLine.create({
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
  createStocktakeCondition2(transaction) {
    return { include: [{ model: InventoryStocktakeLine, as: 'lines' }], transaction };
  }
  listStocktakesInventoryStocktakeFindAndCountAll(locationId, locationIds, limit, page) {
    return InventoryStocktake.findAndCountAll({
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
  }
  postInTransactionInventoryStocktakeFindByPk(id, transaction) {
    return InventoryStocktake.findByPk(id, {
          include: [{ model: InventoryStocktakeLine, as: 'lines' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  postInTransactionInventoryCycleCountTaskFindByPk(stocktake, transaction) {
    return InventoryCycleCountTask.findByPk(stocktake.cycleCountTaskId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  completePosSaleInventoryReservationFindAll(saleId, transaction) {
    return InventoryReservation.findAll({
        where: { saleId, status: 'checkout' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  restorePosSaleReturnInventorySerialFindByPk(allocation, transaction) {
    return InventorySerial.findByPk(allocation.serialId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  restorePosSaleReturnInventoryLotFindByPk(allocation, transaction) {
    return InventoryLot.findByPk(allocation.lotId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  releasePosSaleInventoryEventFindOne(saleId, transaction) {
    return InventoryEvent.findOne({
        where: { eventType: 'sale', reference: saleId },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  releasePosSaleInventoryMovementFindAll(saleEvent, transaction) {
    return InventoryMovement.findAll({
        where: { eventId: saleEvent.id, itemType: 'product' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  releasePosSaleInventoryLotFindByPk(stockMovement, transaction) {
    return InventoryLot.findByPk(stockMovement.lotId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  releasePosSaleInventorySerialFindByPk(stockMovement, transaction) {
    return InventorySerial.findByPk(stockMovement.serialId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  releasePosSaleInventoryReservationFindAll(saleId, transaction) {
    return InventoryReservation.findAll({
        where: { saleId, status: 'checkout' },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
  }
  releasePosSaleInventorySerialFindOne(keyFor, itemId, reservation, serialNumber, transaction) {
    return InventorySerial.findOne({
            where: { ...keyFor('product', itemId), locationId: reservation.locationId, serialNumber },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  /** Model holding the catalog item of an inventory line. */
  itemModel(itemType) {
    return itemType === 'product' ? Product : RawMaterial;
  }
}
