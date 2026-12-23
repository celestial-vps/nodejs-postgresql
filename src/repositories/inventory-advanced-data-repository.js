import { Op } from 'sequelize';
import * as defaultModels from '../config/models.js';
/**
 * Sequelize model code of inventory-advanced-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryAdvancedDataRepository {
  static defaultModels = defaultModels;
  getActiveLocationInventoryLocationFindByPk(InventoryLocation, id, InventoryWarehouse, transaction) {
    return InventoryLocation.findByPk(id, {
      include: [{ model: InventoryWarehouse, as: 'warehouse' }],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  lookupScanCodeCondition(Product, normalized, RawMaterial) {
    return [
        Product.findOne({
          where: { active: true, [Op.or]: [{ barcode: normalized }, { sku: { [Op.iLike]: normalized } }] }
        }),
        RawMaterial.findOne({
          where: { active: true, [Op.or]: [{ barcode: normalized }, { sku: { [Op.iLike]: normalized } }] }
        })
      ];
  }
  listMyPosReservationsInventoryReservationFindAll(InventoryReservation, actorId, Product, InventoryLocation, warehouseId) {
    return InventoryReservation.findAll({
        where: {
          requestedBy: actorId,
          itemType: 'product',
          status: { [Op.in]: ['reserved', 'backordered'] }
        },
        include: [
          { model: Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: true },
          {
            model: InventoryLocation,
            as: 'location',
            attributes: ['id', 'code', 'name', 'warehouseId'],
            ...(warehouseId ? { where: { warehouseId } } : {})
          }
        ],
        order: [['createdAt', 'DESC']]
      });
  }
  createPosReservationInventoryLocationFindOne(InventoryLocation, warehouseId, InventoryWarehouse) {
    return InventoryLocation.findOne({
        where: { warehouseId, active: true, locationType: 'storage' },
        include: [{ model: InventoryWarehouse, as: 'warehouse', where: { active: true } }],
        order: [['code', 'ASC']]
      });
  }
  createPosReservationProductFindByPk(Product, productId) {
    return Product.findByPk(productId);
  }
  createPosReservationInventoryBalanceFindOrCreate(InventoryBalance, itemKey, productId, location, transaction) {
    return InventoryBalance.findOrCreate({
          where: { ...itemKey('product', productId), locationId: location.id },
          defaults: { ...itemKey('product', productId), locationId: location.id, onHand: '0', reserved: '0', averageCost: '0' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createPosReservationInventorySerialFindAll(InventorySerial, itemKey, productId, location, qty, transaction) {
    return InventorySerial.findAll({
                where: {
                  ...itemKey('product', productId),
                  locationId: location.id,
                  status: 'available',
                  isOnHold: false
                },
                order: [['serialNumber', 'ASC']],
                limit: qty,
                transaction,
                lock: transaction.LOCK.UPDATE
              });
  }
  createPosReservationInventorySerialFindAll2(InventorySerial, itemKey, productId, location, candidates, transaction) {
    return InventorySerial.findAll({
            where: {
              ...itemKey('product', productId),
              locationId: location.id,
              status: 'available',
              isOnHold: false,
              serialNumber: { [Op.in]: candidates }
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createPosReservationInventoryLotFindOne(InventoryLot, serialRows, transaction) {
    return InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createPosReservationInventoryReservationCreate(InventoryReservation, idGenerator, itemKey, productId, location, qty, serialNumbers, allocated, actorId, clock, reservationTtlHours, transaction) {
    return InventoryReservation.create({
          id: idGenerator(),
          ...itemKey('product', productId),
          locationId: location.id,
          quantity: qty.toFixed(3),
          serialNumbers,
          status: allocated ? 'reserved' : 'backordered',
          reference: 'POS',
          requestedBy: actorId,
          allocatedAt: allocated ? clock() : null,
          expiresAt: new Date(clock().getTime() + reservationTtlHours * 60 * 60 * 1000)
        }, { transaction });
  }
  listTransferOrdersInventoryTransferOrderFindAndCountAll(InventoryTransferOrder, status, transferIncludes, limit, page) {
    return InventoryTransferOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: transferIncludes,
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createTransferOrderItemFindByPk(Item, line, transaction) {
    return Item.findByPk(line.itemId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createTransferOrderInventoryTransferOrderCreate(InventoryTransferOrder, idGenerator, source, destination, actorId, input, transaction) {
    return InventoryTransferOrder.create({
          id: idGenerator(),
          sourceLocationId: source.id,
          destinationLocationId: destination.id,
          status: 'pending_approval',
          requestedBy: actorId,
          notes: input.notes ?? null,
          scheduledDispatchAt: input.scheduledDispatchAt ?? null
        }, { transaction });
  }
  createTransferOrderInventoryTransferOrderLineBulkCreate(InventoryTransferOrderLine, input, idGenerator, order, itemKey, transaction) {
    return InventoryTransferOrderLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          transferOrderId: order.id,
          ...itemKey(line.itemType, line.itemId),
          quantity: Number(line.quantity).toFixed(3),
          serialNumbers: line.serialNumbers ?? []
        })), { transaction });
  }
  createTransferOrderInventoryTransferOrderFindByPk(InventoryTransferOrder, order, transferIncludes, transaction) {
    return InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        });
  }
  decideTransferOrderInventoryTransferOrderFindByPk2(InventoryTransferOrder, id, transaction) {
    return InventoryTransferOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  dispatchTransferOrderInventoryTransferOrderFindByPk3(InventoryTransferOrder, id, InventoryTransferOrderLine, transaction) {
    return InventoryTransferOrder.findByPk(id, {
          include: [{ model: InventoryTransferOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  dispatchTransferOrderInventoryLocationFindOne(InventoryLocation, source, transaction) {
    return InventoryLocation.findOne({
          where: { warehouseId: source.warehouseId, locationType: 'transit', active: true },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  dispatchTransferOrderInventoryLocationCreate(InventoryLocation, idGenerator, source, transaction) {
    return InventoryLocation.create({
            id: idGenerator(),
            warehouseId: source.warehouseId,
            code: `TRANSIT-${source.id.slice(0, 8).toUpperCase()}`,
            name: `Transit ${source.warehouse.name}`,
            locationType: 'transit'
          }, { transaction });
  }
  dispatchTransferOrderInventoryTransferOrderFindByPk4(InventoryTransferOrder, order, transferIncludes, transaction) {
    return InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        });
  }
  receiveTransferOrderInventoryTransferOrderFindByPk5(InventoryTransferOrder, id, InventoryTransferOrderLine, transaction) {
    return InventoryTransferOrder.findByPk(id, {
          include: [{ model: InventoryTransferOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  receiveTransferOrderInventoryTransferOrderFindByPk6(InventoryTransferOrder, order, transferIncludes, transaction) {
    return InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        });
  }
}
