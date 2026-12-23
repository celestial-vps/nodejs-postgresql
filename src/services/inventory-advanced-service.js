import { randomUUID } from 'node:crypto';

import { AppError } from '../utils/errors.js';
import { config } from '../config/env.js';
import { inventoryService } from './inventory-service.js';
import { InventoryAdvancedRepository } from '../repositories/inventory-advanced-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { InventoryAdvancedDataRepository } from '../repositories/inventory-advanced-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new InventoryAdvancedDataRepository();

const asPlain = (value) => value?.get ? value.get({ plain: true }) : value;
const itemKey = (itemType, itemId) => itemType === 'product'
  ? { itemType, productId: itemId, rawMaterialId: null }
  : { itemType, productId: null, rawMaterialId: itemId };

export function createInventoryAdvancedService({
  db,
  inventory = inventoryService,
  idGenerator = randomUUID,
  reservationTtlHours = config.inventoryReservationMaintenance.ttlHours,
  clock = () => new Date(),
  models: modelOverrides = {}
} = {}) {
  const sqlRepository = new InventoryAdvancedRepository(db);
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
  } = { ...InventoryAdvancedDataRepository.defaultModels, ...modelOverrides };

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
    const location = await dataRepository.getActiveLocationInventoryLocationFindByPk(InventoryLocation, id, InventoryWarehouse, transaction);
    if (!location?.active || !location.warehouse?.active) {
      throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi gudang tidak ditemukan atau nonaktif');
    }
    return location;
  }

  return {
    async lookupScanCode({ code, warehouseId }) {
      const normalized = code.trim();
      const [product, rawMaterial] = await Promise.all(dataRepository.lookupScanCodeCondition(Product, normalized, RawMaterial));
      if (product && rawMaterial) {
        throw new AppError(409, 'AMBIGUOUS_SCAN_CODE', 'Kode cocok dengan produk dan bahan baku; gunakan SKU/barcode yang unik');
      }
      const item = product ?? rawMaterial;
      if (!item) throw new AppError(404, 'SCAN_ITEM_NOT_FOUND', 'Barcode atau SKU tidak ditemukan');
      const itemType = product ? 'product' : 'raw-material';
      const itemId = item.id;
      const balances = await sqlRepository.statement({ itemType, itemId, warehouseId: warehouseId ?? null });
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
      return dataRepository.listMyPosReservationsInventoryReservationFindAll(InventoryReservation, actorId, Product, InventoryLocation, warehouseId);
    },

    async createPosReservation({ productId, quantity, warehouseId, serialNumbers = [] }, actorId) {
      const location = await dataRepository.createPosReservationInventoryLocationFindOne(InventoryLocation, warehouseId, InventoryWarehouse);
      if (!location) throw new AppError(400, 'POS_WAREHOUSE_UNAVAILABLE', 'Gudang POS tidak memiliki lokasi penyimpanan aktif');
      const item = await dataRepository.createPosReservationProductFindByPk(Product, productId);
      if (!item?.active) throw new AppError(404, 'INVENTORY_ITEM_NOT_FOUND', 'Produk tidak ditemukan atau nonaktif');
      return new TransactionManager(db).run(async (transaction) => {
        const [balance] = await dataRepository.createPosReservationInventoryBalanceFindOrCreate(InventoryBalance, itemKey, productId, location, transaction);
        await records.reload(balance, { transaction, lock: transaction.LOCK.UPDATE });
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
            : (await dataRepository.createPosReservationInventorySerialFindAll(InventorySerial, itemKey, productId, location, qty, transaction)).map((serial) => serial.serialNumber);
          if (allocated && candidates.length !== qty) {
            throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Pilih satu nomor seri yang tersedia untuk setiap unit');
          }
          serialRows = allocated ? await dataRepository.createPosReservationInventorySerialFindAll2(InventorySerial, itemKey, productId, location, candidates, transaction) : [];
          if (allocated && serialRows.length !== qty) throw new AppError(409, 'RESERVATION_SERIAL_UNAVAILABLE', 'Satu atau lebih nomor seri tidak tersedia');
          if (allocated && await dataRepository.createPosReservationInventoryLotFindOne(InventoryLot, serialRows, transaction)) {
            throw new AppError(409, 'RECALLED_STOCK_BLOCKED', 'Nomor seri dari lot yang ditahan tidak dapat direservasi');
          }
          if (allocated) for (const serial of serialRows) await records.update(serial, { status: 'reserved' }, { transaction });
          serialNumbers = allocated ? candidates : [];
        } else if (serialNumbers.length) {
          throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
        }
        if (allocated) await records.update(balance, { reserved: (Number(balance.reserved) + qty).toFixed(3) }, { transaction });
        return dataRepository.createPosReservationInventoryReservationCreate(InventoryReservation, idGenerator, itemKey, productId, location, qty, serialNumbers, allocated, actorId, clock, reservationTtlHours, transaction);
      });
    },

    async listTransferOrders({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await dataRepository.listTransferOrdersInventoryTransferOrderFindAndCountAll(InventoryTransferOrder, status, transferIncludes, limit, page);
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createTransferOrder(input, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        const [source, destination] = await Promise.all([
          getActiveLocation(input.sourceLocationId, transaction),
          getActiveLocation(input.destinationLocationId, transaction)
        ]);
        if (source.id === destination.id || source.warehouseId === destination.warehouseId) {
          throw new AppError(400, 'INVALID_TRANSFER_ROUTE', 'Transfer order harus berpindah antar-gudang yang berbeda');
        }
        for (const line of input.items) {
          const Item = line.itemType === 'product' ? Product : RawMaterial;
          const item = await dataRepository.createTransferOrderItemFindByPk(Item, line, transaction);
          if (!item?.active) throw new AppError(400, 'INVALID_TRANSFER_ITEM', 'Barang transfer tidak ditemukan atau nonaktif');
          if (item.trackingMode === 'serial_number' &&
              (Number(line.quantity) !== line.serialNumbers.length || !Number.isInteger(Number(line.quantity)))) {
            throw new AppError(400, 'SERIALS_REQUIRED', 'Nomor seri harus dipilih untuk setiap unit barang serial');
          }
          if (item.trackingMode !== 'serial_number' && line.serialNumbers.length) {
            throw new AppError(400, 'SERIALS_NOT_ALLOWED', 'Nomor seri hanya dapat dimasukkan untuk barang serial');
          }
        }
        const order = await dataRepository.createTransferOrderInventoryTransferOrderCreate(InventoryTransferOrder, idGenerator, source, destination, actorId, input, transaction);
        await dataRepository.createTransferOrderInventoryTransferOrderLineBulkCreate(InventoryTransferOrderLine, input, idGenerator, order, itemKey, transaction);
        return asPlain(await dataRepository.createTransferOrderInventoryTransferOrderFindByPk(InventoryTransferOrder, order, transferIncludes, transaction));
      });
    },

    async decideTransferOrder(id, actorId, decision, decisionNote = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const order = await dataRepository.decideTransferOrderInventoryTransferOrderFindByPk2(InventoryTransferOrder, id, transaction);
        if (!order) throw new AppError(404, 'TRANSFER_ORDER_NOT_FOUND', 'Transfer order tidak ditemukan');
        if (order.status !== 'pending_approval') {
          throw new AppError(409, 'TRANSFER_ORDER_INVALID_STATE', 'Transfer order tidak lagi menunggu persetujuan');
        }
        if (order.requestedBy === actorId) {
          throw new AppError(403, 'TRANSFER_SELF_APPROVAL', 'Pemohon tidak boleh menyetujui transfer order sendiri');
        }
        await records.update(order, {
          status: decision,
          decisionBy: actorId,
          decisionNote: decisionNote?.trim() || null
        }, { transaction });
        return asPlain(order);
      });
    },

    async dispatchTransferOrder(id, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        const order = await dataRepository.dispatchTransferOrderInventoryTransferOrderFindByPk3(InventoryTransferOrder, id, InventoryTransferOrderLine, transaction);
        if (!order) throw new AppError(404, 'TRANSFER_ORDER_NOT_FOUND', 'Transfer order tidak ditemukan');
        if (order.status !== 'approved') throw new AppError(409, 'TRANSFER_ORDER_INVALID_STATE', 'Transfer order harus disetujui sebelum dikirim');
        if (order.scheduledDispatchAt && new Date(order.scheduledDispatchAt).getTime() > Date.now()) {
          throw new AppError(409, 'TRANSFER_NOT_DUE', `Transfer baru dapat dikirim pada ${new Date(order.scheduledDispatchAt).toISOString()}`);
        }
        const source = await getActiveLocation(order.sourceLocationId, transaction);
        const destination = await getActiveLocation(order.destinationLocationId, transaction);
        let transit = await dataRepository.dispatchTransferOrderInventoryLocationFindOne(InventoryLocation, source, transaction);
        if (!transit) {
          transit = await dataRepository.dispatchTransferOrderInventoryLocationCreate(InventoryLocation, idGenerator, source, transaction);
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
        await records.update(order, {
          status: 'dispatched',
          transitLocationId: transit.id,
          dispatchedAt: new Date()
        }, { transaction });
        return asPlain(await dataRepository.dispatchTransferOrderInventoryTransferOrderFindByPk4(InventoryTransferOrder, order, transferIncludes, transaction));
      });
    },

    async receiveTransferOrder(id, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        const order = await dataRepository.receiveTransferOrderInventoryTransferOrderFindByPk5(InventoryTransferOrder, id, InventoryTransferOrderLine, transaction);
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
        await records.update(order, { status: 'received', receivedAt: new Date() }, { transaction });
        return asPlain(await dataRepository.receiveTransferOrderInventoryTransferOrderFindByPk6(InventoryTransferOrder, order, transferIncludes, transaction));
      });
    }
  };
}

export const inventoryAdvancedService = createInventoryAdvancedService();
