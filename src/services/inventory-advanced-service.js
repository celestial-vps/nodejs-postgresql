import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import * as defaultModels from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { config } from '../config/env.js';
import { inventoryService } from './inventory-service.js';

const asPlain = (value) => value?.get ? value.get({ plain: true }) : value;
const itemKey = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryAdvancedService({
  db = sequelize,
  inventory = inventoryService,
  idGenerator = randomUUID,
  reservationTtlHours = config.inventoryReservationMaintenance.ttlHours,
  clock = () => new Date(),
  models: modelOverrides = {}
} = {}) {
  const {
    InventoryBalance,
    InventoryLot,
    InventoryLocation,
    InventoryReservation,
    InventorySerial,
    InventoryTransferOrder,
    InventoryTransferOrderLine,
    InventoryWarehouse,
    Product,
    RawMaterial
  } = { ...defaultModels, ...modelOverrides };

  const transferIncludes = [
    { model: InventoryLocation, as: 'sourceLocation', attributes: ['id', 'code', 'name', 'warehouseId'] },
    { model: InventoryLocation, as: 'destinationLocation', attributes: ['id', 'code', 'name', 'warehouseId'] },
    { model: InventoryLocation, as: 'transitLocation', attributes: ['id', 'code', 'name'], required: false },
    {
      model: InventoryTransferOrderLine,
      as: 'items',
      include: [
        { model: Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
        { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
      ]
    }
  ];

  async function getActiveLocation(id, transaction) {
    const location = await InventoryLocation.findByPk(id, {
      include: [{ model: InventoryWarehouse, as: 'warehouse' }],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!location?.active || !location.warehouse?.active) {
      throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan atau nonaktif');
    }
    return location;
  }

  return {
    async lookupScanCode({ code, warehouseId }) {
      const normalized = code.trim();
      const [product, rawMaterial] = await Promise.all([
        Product.findOne({
          where: { active: true, [Op.or]: [{ barcode: normalized }, { sku: { [Op.iLike]: normalized } }] }
        }),
        RawMaterial.findOne({
          where: { active: true, [Op.or]: [{ barcode: normalized }, { sku: { [Op.iLike]: normalized } }] }
        })
      ]);
      if (product && rawMaterial) {
        throw new AppError(409, 'AMBIGUOUS_SCAN_CODE', 'Kode cocok dengan produk dan bahan baku; gunakan SKU/barcode yang unik');
      }
      const item = product ?? rawMaterial;
      if (!item) throw new AppError(404, 'SCAN_ITEM_NOT_FOUND', 'Barcode atau SKU tidak ditemukan');
      const itemType = product ? 'product' : 'raw-material';
      const itemId = item.id;
      const balances = await db.query(
        `SELECT w.id AS "warehouseId", w.code AS "warehouseCode", w.name AS "warehouseName",
                SUM(b.on_hand - b.reserved)::numeric AS available
         FROM inventory_balances b
         JOIN inventory_locations l ON l.id = b.location_id
           AND l.active = true AND l.location_type IN ('storage', 'bin')
         JOIN inventory_warehouses w ON w.id = l.warehouse_id AND w.active = true
         WHERE b.item_type = :itemType
           AND COALESCE(b.product_id, b.raw_material_id) = :itemId
           AND (:warehouseId::uuid IS NULL OR w.id = :warehouseId)
         GROUP BY w.id, w.code, w.name
         ORDER BY w.name`,
        {
          replacements: { itemType, itemId, warehouseId: warehouseId ?? null },
          type: QueryTypes.SELECT
        }
      );
      return {
        itemType,
        id: item.id,
        sku: item.sku,
        barcode: item.barcode,
        name: item.name,
        unit: item.unit,
        trackingMode: item.trackingMode,
        ...(product ? { salePrice: product.salePrice } : {}),
        availableByWarehouse: balances.map((row) => ({ ...row, available: Number(row.available) }))
      };
    },

    async listMyPosReservations(actorId, warehouseId) {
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
    },

    async createPosReservation({ productId, quantity, warehouseId, serialNumbers = [] }, actorId) {
      const location = await InventoryLocation.findOne({
        where: { warehouseId, active: true, locationType: 'storage' },
        include: [{ model: InventoryWarehouse, as: 'warehouse', where: { active: true } }],
        order: [['code', 'ASC']]
      });
      if (!location) throw new AppError(400, 'POS_WAREHOUSE_UNAVAILABLE', 'Gudang POS tidak memiliki lokasi penyimpanan aktif');
      const item = await Product.findByPk(productId);
      if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Produk tidak ditemukan atau nonaktif');
      return db.transaction(async (transaction) => {
        const [balance] = await InventoryBalance.findOrCreate({
          where: { ...itemKey('product', productId), locationId: location.id },
          defaults: { ...itemKey('product', productId), locationId: location.id, onHand: '0', reserved: '0', averageCost: '0' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        await balance.reload({ transaction, lock: transaction.LOCK.UPDATE });
        const qty = Number(quantity);
        const available = Number(balance.onHand) - Number(balance.reserved);
        const allocated = available >= qty;
        let serialRows = [];
        if (item.trackingMode === 'serial_number') {
          if (!Number.isInteger(qty)) throw new AppError(400, 'SERIAL_QUANTITY_INVALID', 'Barang serial harus menggunakan jumlah bulat');
          const candidates = !allocated
            ? []
            : serialNumbers.length
            ? serialNumbers
            : (await InventorySerial.findAll({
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
              })).map((serial) => serial.serialNumber);
          if (allocated && candidates.length !== qty) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Pilih satu nomor seri yang tersedia untuk setiap unit');
          }
          serialRows = allocated ? await InventorySerial.findAll({
            where: {
              ...itemKey('product', productId),
              locationId: location.id,
              status: 'available',
              isOnHold: false,
              serialNumber: { [Op.in]: candidates }
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          }) : [];
          if (allocated && serialRows.length !== qty) throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Satu atau lebih nomor seri tidak tersedia');
          if (allocated && await InventoryLot.findOne({
            where: {
              id: { [Op.in]: serialRows.map((serial) => serial.lotId).filter(Boolean) },
              isOnHold: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          })) {
            throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri dari lot yang ditahan tidak dapat direservasi');
          }
          if (allocated) for (const serial of serialRows) await serial.update({ status: 'reserved' }, { transaction });
          serialNumbers = allocated ? candidates : [];
        } else if (serialNumbers.length) {
          throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
        }
        if (allocated) await balance.update({ reserved: (Number(balance.reserved) + qty).toFixed(3) }, { transaction });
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
      });
    },

    async listTransferOrders({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await InventoryTransferOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: transferIncludes,
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createTransferOrder(input, actorId) {
      return db.transaction(async (transaction) => {
        const [source, destination] = await Promise.all([
          getActiveLocation(input.sourceLocationId, transaction),
          getActiveLocation(input.destinationLocationId, transaction)
        ]);
        if (source.id === destination.id || source.warehouseId === destination.warehouseId) {
          throw new AppError(400, 'INVALID_TRANSFER_ROUTE', 'Transfer order harus berpindah antar-gudang yang berbeda');
        }
        for (const line of input.items) {
          const Item = line.itemType === 'product' ? Product : RawMaterial;
          const item = await Item.findByPk(line.itemId, { transaction, lock: transaction.LOCK.UPDATE });
          if (!item?.active) throw new AppError(400, 'INVALID_TRANSFER_ITEM', 'Barang transfer tidak ditemukan atau nonaktif');
          if (item.trackingMode === 'serial_number' &&
              (Number(line.quantity) !== line.serialNumbers.length || !Number.isInteger(Number(line.quantity)))) {
            throw new AppError(400, 'SERIALS_REQUIRED', 'Nomor seri harus dipilih untuk setiap unit barang serial');
          }
          if (item.trackingMode !== 'serial_number' && line.serialNumbers.length) {
            throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
          }
        }
        const order = await InventoryTransferOrder.create({
          id: idGenerator(),
          sourceLocationId: source.id,
          destinationLocationId: destination.id,
          status: 'pending_approval',
          requestedBy: actorId,
          notes: input.notes ?? null,
          scheduledDispatchAt: input.scheduledDispatchAt ?? null
        }, { transaction });
        await InventoryTransferOrderLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          transferOrderId: order.id,
          ...itemKey(line.itemType, line.itemId),
          quantity: Number(line.quantity).toFixed(3),
          serialNumbers: line.serialNumbers ?? []
        })), { transaction });
        return asPlain(await InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        }));
      });
    },

    async decideTransferOrder(id, actorId, decision, decisionNote = null) {
      return db.transaction(async (transaction) => {
        const order = await InventoryTransferOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!order) throw new AppError(404, 'TRANSFER_ORDER_NOT_FOUND', 'Transfer order tidak ditemukan');
        if (order.status !== 'pending_approval') {
          throw new AppError(409, 'TRANSFER_ORDER_INVALID_STATE', 'Transfer order tidak lagi menunggu persetujuan');
        }
        if (order.requestedBy === actorId) {
          throw new AppError(403, 'TRANSFER_SELF_APPROVAL', 'Pemohon tidak boleh menyetujui transfer order sendiri');
        }
        await order.update({
          status: decision,
          decisionBy: actorId,
          decisionNote: decisionNote?.trim() || null
        }, { transaction });
        return asPlain(order);
      });
    },

    async dispatchTransferOrder(id, actorId) {
      return db.transaction(async (transaction) => {
        const order = await InventoryTransferOrder.findByPk(id, {
          include: [{ model: InventoryTransferOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'TRANSFER_ORDER_NOT_FOUND', 'Transfer order tidak ditemukan');
        if (order.status !== 'approved') throw new AppError(409, 'TRANSFER_ORDER_INVALID_STATE', 'Transfer order harus disetujui sebelum dikirim');
        if (order.scheduledDispatchAt && new Date(order.scheduledDispatchAt).getTime() > Date.now()) {
          throw new AppError(409, 'TRANSFER_NOT_DUE', `Transfer baru dapat dikirim pada ${new Date(order.scheduledDispatchAt).toISOString()}`);
        }
        const source = await getActiveLocation(order.sourceLocationId, transaction);
        const destination = await getActiveLocation(order.destinationLocationId, transaction);
        let transit = await InventoryLocation.findOne({
          where: { warehouseId: source.warehouseId, locationType: 'transit', active: true },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!transit) {
          transit = await InventoryLocation.create({
            id: idGenerator(),
            warehouseId: source.warehouseId,
            code: `TRANSIT-${source.id.slice(0, 8).toUpperCase()}`,
            name: `Transit ${source.warehouse.name}`,
            locationType: 'transit'
          }, { transaction });
        }
        const lines = order.items.map((line) => ({
          itemType: line.itemType,
          itemId: line.productId ?? line.rawMaterialId,
          quantity: line.quantity,
          serialNumbers: line.serialNumbers
        }));
        await inventory.transfer({
          fromLocationId: source.id,
          toLocationId: transit.id,
          reference: order.id,
          notes: `Dispatch transfer order ${order.id}`,
          lines
        }, actorId, transaction);
        await order.update({
          status: 'dispatched',
          transitLocationId: transit.id,
          dispatchedAt: new Date()
        }, { transaction });
        return asPlain(await InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        }));
      });
    },

    async receiveTransferOrder(id, actorId) {
      return db.transaction(async (transaction) => {
        const order = await InventoryTransferOrder.findByPk(id, {
          include: [{ model: InventoryTransferOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'TRANSFER_ORDER_NOT_FOUND', 'Transfer order tidak ditemukan');
        if (order.status !== 'dispatched' || !order.transitLocationId) {
          throw new AppError(409, 'TRANSFER_ORDER_INVALID_STATE', 'Hanya transfer order dalam perjalanan yang dapat diterima');
        }
        const destination = await getActiveLocation(order.destinationLocationId, transaction);
        const lines = order.items.map((line) => ({
          itemType: line.itemType,
          itemId: line.productId ?? line.rawMaterialId,
          quantity: line.quantity,
          serialNumbers: line.serialNumbers
        }));
        await inventory.transfer({
          fromLocationId: order.transitLocationId,
          toLocationId: destination.id,
          reference: order.id,
          notes: `Receive transfer order ${order.id}`,
          lines
        }, actorId, transaction);
        await order.update({ status: 'received', receivedAt: new Date() }, { transaction });
        return asPlain(await InventoryTransferOrder.findByPk(order.id, {
          include: transferIncludes,
          transaction
        }));
      });
    }
  };
}

export const inventoryAdvancedService = createInventoryAdvancedService();
