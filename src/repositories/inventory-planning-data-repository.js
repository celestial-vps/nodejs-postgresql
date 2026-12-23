import { Op } from 'sequelize';
import { InventoryBalance, InventoryLot, InventoryLocation, InventoryPutawayTask, InventoryReservation, InventoryReorderSetting, InventorySerial, InventoryWarehouse, Product, RawMaterial, Vendor } from '../config/models.js';
/**
 * Sequelize model code of inventory-planning-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryPlanningDataRepository {
  static modelsDefaults = {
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
  };
  getLocationInScopeInventoryLocationFindByPk(models, locationId, transaction) {
    return models.InventoryLocation.findByPk(locationId, {
      include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction
    });
  }
  locationIdsInScopeInventoryLocationFindAll(models, branchIds) {
    return models.InventoryLocation.findAll({
      attributes: ['id'],
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
        where: { branchId: { [Op.in]: branchIds } } }]
    });
  }
  createInventoryPlanningServiceCondition(models) {
    return [
    { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    {
      model: models.InventoryLocation,
      as: 'location',
      attributes: ['id', 'code', 'name', 'warehouseId'],
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] }]
    }
  ];
  }
  createInventoryPlanningServiceCondition2(models) {
    return [
    { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false },
    { model: models.InventoryLocation, as: 'sourceLocation', attributes: ['id', 'code', 'name'] },
    { model: models.InventoryLocation, as: 'binLocation', attributes: ['id', 'code', 'name'] }
  ];
  }
  getBalanceInventoryBalanceFindOrCreate(models, key, locationId, transaction) {
    return models.InventoryBalance.findOrCreate({
      where: { ...key, locationId },
      defaults: { ...key, locationId, onHand: '0', reserved: '0', averageCost: '0' },
      transaction
    });
  }
  transitionReservationInventorySerialFindOne(models, itemKey, reservation, itemId, serialNumber, transaction) {
    return models.InventorySerial.findOne({
          where: {
            ...itemKey(reservation.itemType, itemId),
            locationId: reservation.locationId,
            serialNumber,
            status: 'reserved'
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  forecastInventoryWarehouseFindByPk(models, warehouseId) {
    return models.InventoryWarehouse.findByPk(warehouseId);
  }
  createDraftPurchaseOrdersFromForecastCondition(branchIds) {
    return { [Op.in]: branchIds };
  }
  createDraftPurchaseOrdersFromForecastInventoryWarehouseFindAll(models, warehouseWhere) {
    return models.InventoryWarehouse.findAll({
        where: warehouseWhere,
        attributes: ['id', 'branchId'],
        order: [['id', 'ASC']]
      });
  }
  createDraftPurchaseOrdersFromForecastInventoryReorderSettingFindAll(models, warehouseIds) {
    return models.InventoryReorderSetting.findAll({
        where: { warehouseId: { [Op.in]: warehouseIds } },
        order: [['warehouseId', 'ASC'], ['itemType', 'ASC']]
      });
  }
  createDraftPurchaseOrdersFromForecastProductFindAll(models, productIds) {
    return models.Product.findAll({ where: { id: { [Op.in]: productIds }, active: true }, attributes: ['id', 'vendorId', 'costPrice'] });
  }
  createDraftPurchaseOrdersFromForecastRawMaterialFindAll(models, rawMaterialIds) {
    return models.RawMaterial.findAll({ where: { id: { [Op.in]: rawMaterialIds }, active: true }, attributes: ['id', 'preferredVendorId', 'unitCost'] });
  }
  createDraftPurchaseOrdersFromForecastVendorFindAll(models, vendorIds) {
    return models.Vendor.findAll({
        where: { id: { [Op.in]: vendorIds }, active: true }, attributes: ['id']
      });
  }
  stockAgeingInventoryWarehouseFindByPk(models, warehouseId) {
    return models.InventoryWarehouse.findByPk(warehouseId);
  }
  listReservationsInventoryReservationFindAndCountAll(models, status, reservationIncludes, branchIds, limit, page) {
    return models.InventoryReservation.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: reservationIncludes.map((include) => include.as === 'location' && Array.isArray(branchIds)
          ? { ...include, required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'], required: true, where: { branchId: { [Op.in]: branchIds } } }] }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createReservationItemFindByPk(Item, input, transaction) {
    return Item.findByPk(input.itemId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createReservationInventoryLocationFindByPk(models, input, transaction) {
    return models.InventoryLocation.findByPk(input.locationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createReservationInventorySerialFindAll(models, itemKey, input, location, quantity, transaction) {
    return models.InventorySerial.findAll({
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
              });
  }
  createReservationInventorySerialFindAll2(models, itemKey, input, location, requestedSerialNumbers, transaction) {
    return models.InventorySerial.findAll({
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
  }
  createReservationInventoryLotFindOne(models, serialRows, transaction) {
    return models.InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createReservationInventoryReservationCreate(models, idGenerator, itemKey, input, location, quantity, allocated, serialRows, serialNumbers, actorId, clock, reservationTtlHours, transaction) {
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
  }
  allocateReservationInventoryReservationFindByPk(models, id, transaction) {
    return models.InventoryReservation.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  allocateReservationItemFindByPk2(Item, itemId, transaction) {
    return Item.findByPk(itemId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  allocateReservationInventorySerialFindAll3(models, itemKey, reservation, itemId, quantity, transaction) {
    return models.InventorySerial.findAll({
                where: { ...itemKey(reservation.itemType, itemId), locationId: reservation.locationId, status: 'available', isOnHold: false },
                order: [['serialNumber', 'ASC']],
                limit: quantity,
                transaction,
                lock: transaction.LOCK.UPDATE
              });
  }
  allocateReservationInventorySerialFindAll4(models, itemKey, reservation, itemId, serialNumbers, transaction) {
    return models.InventorySerial.findAll({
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
  }
  allocateReservationInventoryLotFindOne2(models, serialRows, transaction) {
    return models.InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  releaseReservationInventoryReservationFindByPk2(models, id, transaction) {
    return models.InventoryReservation.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  expireReservationsInventoryReservationFindAll(models, now) {
    return models.InventoryReservation.findAll({
        where: {
          status: { [Op.in]: ['reserved', 'backordered'] },
          expiresAt: { [Op.lte]: now }
        },
        order: [['expiresAt', 'ASC'], ['createdAt', 'ASC']],
        limit: 500
      });
  }
  expireReservationsInventoryReservationFindByPk3(models, candidate, transaction) {
    return models.InventoryReservation.findByPk(candidate.id, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  allocateAvailableBackordersInventoryReservationFindAll(models, now) {
    return models.InventoryReservation.findAll({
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
  }
  listBinsInventoryWarehouseFindByPk(models, warehouseId) {
    return models.InventoryWarehouse.findByPk(warehouseId);
  }
  listBinsInventoryLocationFindAndCountAll(models, warehouseId, branchIds, limit, page) {
    return models.InventoryLocation.findAndCountAll({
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
  }
  capacityReportInventoryWarehouseFindByPk(models, warehouseId) {
    return models.InventoryWarehouse.findByPk(warehouseId);
  }
  updateWarehouseCapacityInventoryWarehouseFindByPk(models, id) {
    return models.InventoryWarehouse.findByPk(id);
  }
  updateBinCapacityInventoryLocationFindByPk(models, id) {
    return models.InventoryLocation.findByPk(id);
  }
  createBinInventoryWarehouseFindByPk(models, input) {
    return models.InventoryWarehouse.findByPk(input.warehouseId);
  }
  createBinInventoryLocationFindByPk(models, input) {
    return models.InventoryLocation.findByPk(input.parentLocationId);
  }
  createBinInventoryLocationCreate(models, idGenerator, warehouse, input) {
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
  }
  listPutawayTasksInventoryPutawayTaskFindAndCountAll(models, status, putawayIncludes, branchIds, limit, page) {
    return models.InventoryPutawayTask.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: putawayIncludes.map((include) => ['sourceLocation', 'binLocation'].includes(include.as) && Array.isArray(branchIds)
          ? { ...include, required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }] }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createPutawayTaskInventoryLocationFindByPk(models, input) {
    return models.InventoryLocation.findByPk(input.fromLocationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
        });
  }
  createPutawayTaskInventoryLocationFindByPk2(models, input) {
    return models.InventoryLocation.findByPk(input.binLocationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
        });
  }
  createPutawayTaskItemFindByPk(Item, input) {
    return Item.findByPk(input.itemId);
  }
  createPutawayTaskInventoryBalanceFindOne(models, itemKey, input, source) {
    return models.InventoryBalance.findOne({
        where: { ...itemKey(input.itemType, input.itemId), locationId: source.id }
      });
  }
  createPutawayTaskInventoryPutawayTaskCreate(models, idGenerator, itemKey, input, source, bin, actorId) {
    return models.InventoryPutawayTask.create({
        id: idGenerator(),
        ...itemKey(input.itemType, input.itemId),
        fromLocationId: source.id,
        binLocationId: bin.id,
        quantity: input.quantity,
        reference: input.reference ?? null,
        createdBy: actorId
      });
  }
  completePutawayTaskInventoryPutawayTaskFindByPk(models, id, transaction) {
    return models.InventoryPutawayTask.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
}
