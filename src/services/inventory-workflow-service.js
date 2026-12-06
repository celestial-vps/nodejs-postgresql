import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  FulfillmentOrder,
  InventoryCycleCountSchedule,
  InventoryCycleCountTask,
  InventoryEvent,
  InventoryLocation,
  InventoryLot,
  InventoryMovement,
  InventoryQualityInspection,
  InventoryQualityInspectionLine,
  InventoryRecallEvent,
  InventorySerial,
  InventoryStocktake,
  InventoryWarehouse,
  Customer,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderReceipt,
  PurchaseOrderReceiptLine,
  RawMaterial,
  Sale,
  SaleItem,
  SupplierReturn,
  SupplierReturnLine,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { postPurchaseReceiptJournal } from './accounting-service.js';
import { inventoryService } from './inventory-service.js';

const asPlain = (value) => value?.get ? value.get({ plain: true }) : value;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date, days) => {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};
const currencyCents = (amount) => Math.round(Number(amount) * 100);

function allocateLandedCost(total, lines) {
  const totalCents = currencyCents(total);
  const weights = lines.map((line) => Number(line.quantity) * Number(line.unitCost));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalCents > 0 && weightTotal <= 0) {
    throw new AppError(400, 'LANDED_COST_BASIS_ZERO', 'Biaya perolehan tidak dapat dialokasikan karena nilai barang penerimaan nol');
  }
  if (!totalCents) return lines.map(() => 0);
  const exactShares = weights.map((weight) => totalCents * weight / weightTotal);
  const shares = exactShares.map(Math.floor);
  let remainder = totalCents - shares.reduce((sum, share) => sum + share, 0);
  const order = exactShares
    .map((share, index) => ({ index, fraction: share - shares[index] }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (let index = 0; index < remainder; index += 1) shares[order[index].index] += 1;
  return shares;
}

const workflowModels = {
  FulfillmentOrder,
  InventoryCycleCountSchedule,
  InventoryCycleCountTask,
  InventoryEvent,
  InventoryLocation,
  InventoryLot,
  InventoryMovement,
  InventoryQualityInspection,
  InventoryQualityInspectionLine,
  InventoryRecallEvent,
  InventorySerial,
  InventoryStocktake,
  InventoryWarehouse,
  Customer,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderReceipt,
  PurchaseOrderReceiptLine,
  RawMaterial,
  Sale,
  SaleItem,
  SupplierReturn,
  SupplierReturnLine,
  Vendor
};

export function createInventoryWorkflowService({
  db = sequelize,
  inventory = inventoryService,
  accountingPoster = postPurchaseReceiptJournal,
  models = workflowModels,
  idGenerator = randomUUID
} = {}) {
  const orderIncludes = [
    { model: models.Vendor, as: 'vendor', attributes: ['id', 'name'] },
    { model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name'] },
    {
      model: models.PurchaseOrderLine,
      as: 'items',
      include: [
        { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false },
        { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false }
      ]
    },
    { model: models.PurchaseOrderReceipt, as: 'receipts', include: [{ model: models.PurchaseOrderReceiptLine, as: 'items' }] }
  ];

  async function loadPurchaseOrder(id, transaction) {
    return models.PurchaseOrder.findByPk(id, {
      include: orderIncludes,
      transaction
    });
  }

  async function validateSupplierReturnItems(items, transaction) {
    const itemKeys = items.map((line) => `${line.itemType}:${line.itemId}`);
    if (new Set(itemKeys).size !== itemKeys.length) {
      throw new AppError(400, 'DUPLICATE_RETURN_ITEM', 'Barang hanya boleh muncul satu kali pada retur supplier');
    }
    const productIds = items.filter((line) => line.itemType === 'product').map((line) => line.itemId);
    const materialIds = items.filter((line) => line.itemType === 'raw-material').map((line) => line.itemId);
    const [products, materials] = await Promise.all([
      productIds.length
        ? models.Product.findAll({ where: { id: { [Op.in]: productIds }, active: true }, transaction })
        : [],
      materialIds.length
        ? models.RawMaterial.findAll({ where: { id: { [Op.in]: materialIds }, active: true }, transaction })
        : []
    ]);
    if (products.length !== productIds.length || materials.length !== materialIds.length) {
      throw new AppError(400, 'INVALID_RETURN_ITEM', 'Satu atau lebih barang retur tidak ditemukan atau nonaktif');
    }
  }

  return {
    async listPurchaseOrders({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await models.PurchaseOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: orderIncludes,
        order: [['orderDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(asPlain),
        pagination: { page, limit, total: result.count }
      };
    },

    async createPurchaseOrder(input, actorId) {
      return db.transaction(async (transaction) => {
        const [vendor, warehouse] = await Promise.all([
          models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE }),
          models.InventoryWarehouse.findByPk(input.warehouseId, { transaction, lock: transaction.LOCK.UPDATE })
        ]);
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang tidak ditemukan atau nonaktif');
        const itemKeys = input.items.map((line) => `${line.itemType}:${line.itemId}`);
        if (new Set(itemKeys).size !== itemKeys.length) {
          throw new AppError(400, 'DUPLICATE_PURCHASE_ORDER_ITEM', 'Barang hanya boleh muncul satu kali pada PO');
        }
        for (const itemType of ['product', 'raw-material']) {
          const itemIds = input.items.filter((line) => line.itemType === itemType).map((line) => line.itemId);
          if (!itemIds.length) continue;
          const Model = itemType === 'product' ? models.Product : models.RawMaterial;
          const items = await Model.findAll({
            where: { id: { [Op.in]: itemIds }, active: true },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (items.length !== itemIds.length) {
            throw new AppError(400, 'INVALID_PURCHASE_ORDER_ITEM', 'Satu atau lebih barang tidak ditemukan atau nonaktif');
          }
        }
        const order = await models.PurchaseOrder.create({
          id: idGenerator(),
          vendorId: vendor.id,
          warehouseId: warehouse.id,
          status: 'draft',
          orderDate: input.orderDate ?? today(),
          expectedDate: input.expectedDate ?? null,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
        await models.PurchaseOrderLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          purchaseOrderId: order.id,
          itemType: line.itemType,
          productId: line.itemType === 'product' ? line.itemId : null,
          rawMaterialId: line.itemType === 'raw-material' ? line.itemId : null,
          orderedQuantity: Number(line.orderedQuantity).toFixed(3),
          receivedQuantity: '0.000',
          unitCost: Number(line.unitCost).toFixed(2)
        })), { transaction });
        return asPlain(await loadPurchaseOrder(order.id, transaction));
      });
    },

    async orderPurchaseOrder(id) {
      return db.transaction(async (transaction) => {
        const order = await models.PurchaseOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        if (order.status !== 'draft') throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'Hanya PO draft yang dapat dipesan');
        await order.update({ status: 'ordered' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction));
      });
    },

    async cancelPurchaseOrder(id) {
      return db.transaction(async (transaction) => {
        const order = await models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        if (!['draft', 'ordered'].includes(order.status) ||
            order.items.some((line) => Number(line.receivedQuantity) > 0)) {
          throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'PO dengan penerimaan tidak dapat dibatalkan');
        }
        await order.update({ status: 'cancelled' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction));
      });
    },

    async receivePurchaseOrder(id, input, actorId) {
      return db.transaction(async (transaction) => {
        const order = await models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        if (!['ordered', 'partially_received'].includes(order.status)) {
          throw new AppError(409, 'PURCHASE_ORDER_NOT_RECEIVABLE', 'PO harus berstatus dipesan dan belum selesai');
        }
        const lineIds = input.lines.map((line) => line.purchaseOrderLineId);
        if (new Set(lineIds).size !== lineIds.length) {
          throw new AppError(400, 'DUPLICATE_RECEIPT_LINE', 'Baris PO hanya boleh diterima satu kali per penerimaan');
        }

        const baseLines = [];
        for (const receivedLine of input.lines) {
          const line = order.items.find((candidate) => candidate.id === receivedLine.purchaseOrderLineId);
          if (!line) throw new AppError(400, 'PURCHASE_ORDER_LINE_NOT_FOUND', 'Baris penerimaan bukan bagian dari PO ini');
          const quantity = Number(receivedLine.quantity);
          const remaining = Number(line.orderedQuantity) - Number(line.receivedQuantity);
          if (quantity > remaining + 0.000001) {
            throw new AppError(409, 'PURCHASE_ORDER_OVER_RECEIPT', 'Jumlah penerimaan melebihi sisa jumlah PO');
          }
          const unitCost = Number(receivedLine.unitCost ?? line.unitCost);
          baseLines.push({
            id: idGenerator(),
            purchaseOrderLineId: line.id,
            itemType: line.itemType,
            itemId: line.itemType === 'product' ? line.productId : line.rawMaterialId,
            quantity: quantity.toFixed(3),
            unitCost: unitCost.toFixed(2),
            lotNumber: receivedLine.lotNumber,
            expiryDate: receivedLine.expiryDate,
            serialNumbers: receivedLine.serialNumbers ?? [],
            baseValueCents: Math.round(currencyCents(unitCost) * quantity)
          });
          await line.update({
            receivedQuantity: (Number(line.receivedQuantity) + quantity).toFixed(3)
          }, { transaction });
        }

        const warehouse = await models.InventoryWarehouse.findByPk(order.warehouseId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang pada PO tidak aktif');
        let location = await models.InventoryLocation.findOne({
          where: { warehouseId: warehouse.id, active: true, locationType: 'quarantine' },
          order: [['code', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!location) {
          location = await models.InventoryLocation.create({
            id: idGenerator(),
            warehouseId: warehouse.id,
            code: `QC-${warehouse.id.slice(0, 8).toUpperCase()}`,
            name: 'Karantina QC',
            locationType: 'quarantine'
          }, { transaction });
        }

        const landedCostAmount = String(input.landedCostAmount ?? '0');
        const allocations = allocateLandedCost(landedCostAmount, baseLines);
        const receiptLines = baseLines.map((line, index) => {
          const allocatedCents = allocations[index];
          const adjustedUnitCost = Number(line.unitCost) + allocatedCents / 100 / Number(line.quantity);
          return {
            id: line.id,
            purchaseOrderLineId: line.purchaseOrderLineId,
            quantity: line.quantity,
            unitCost: adjustedUnitCost.toFixed(4),
            baseUnitCost: line.unitCost,
            landedCostAmount: (allocatedCents / 100).toFixed(2),
            lotNumber: line.lotNumber,
            expiryDate: line.expiryDate,
            serialNumbers: line.serialNumbers
          };
        });
        const inventoryLines = baseLines.map((line, index) => ({
          itemType: line.itemType,
          itemId: line.itemId,
          quantity: line.quantity,
          unitCost: receiptLines[index].unitCost,
          lotNumber: line.lotNumber,
          expiryDate: line.expiryDate,
          serialNumbers: line.serialNumbers
        }));
        const receipt = await models.PurchaseOrderReceipt.create({
          id: idGenerator(),
          purchaseOrderId: order.id,
          locationId: location.id,
          invoiceNumber: input.invoiceNumber ?? null,
          receivedDate: input.receivedDate ?? today(),
          landedCostAmount,
          landedCostBasis: 'value',
          notes: input.notes ?? null,
          receivedBy: actorId
        }, { transaction });
        await inventory.receive({
          eventType: 'receipt',
          reference: receipt.id,
          notes: `Penerimaan PO ${order.id}`,
          occurredAt: input.receivedDate ?? today(),
          locationId: location.id,
          accountingManaged: true,
          lines: inventoryLines
        }, actorId, transaction);
        await models.PurchaseOrderReceiptLine.bulkCreate(receiptLines.map((line) => ({
          ...line,
          receiptId: receipt.id
        })), { transaction });
        const inspection = await models.InventoryQualityInspection.create({
          id: idGenerator(),
          purchaseOrderReceiptId: receipt.id,
          warehouseId: warehouse.id,
          quarantineLocationId: location.id,
          status: 'pending',
          createdBy: actorId
        }, { transaction });
        await models.InventoryQualityInspectionLine.bulkCreate(receiptLines.map((line, index) => ({
          id: idGenerator(),
          inspectionId: inspection.id,
          receiptLineId: line.id,
          itemType: baseLines[index].itemType,
          productId: baseLines[index].itemType === 'product' ? baseLines[index].itemId : null,
          rawMaterialId: baseLines[index].itemType === 'raw-material' ? baseLines[index].itemId : null,
          quantity: line.quantity,
          serialNumbers: line.serialNumbers ?? [],
          status: 'pending'
        })), { transaction });
        const receiptValueCents = baseLines.reduce((sum, line) => sum + line.baseValueCents, 0) +
          currencyCents(landedCostAmount);
        await accountingPoster({
          id: receipt.id,
          vendorId: order.vendorId,
          invoiceNumber: receipt.invoiceNumber,
          receivedDate: receipt.receivedDate,
          total: (receiptValueCents / 100).toFixed(2),
          createdBy: actorId
        }, transaction);

        const fullyReceived = order.items.every((line) =>
          Number(line.receivedQuantity) >= Number(line.orderedQuantity) - 0.000001
        );
        await order.update({ status: fullyReceived ? 'received' : 'partially_received' }, { transaction });
        return {
          receipt: asPlain(receipt),
          inspection: asPlain(inspection),
          order: asPlain(await loadPurchaseOrder(order.id, transaction))
        };
      });
    },

    async listQualityInspections({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await models.InventoryQualityInspection.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: models.PurchaseOrderReceipt, as: 'receipt', include: [{ model: models.PurchaseOrder, as: 'purchaseOrder', include: [{ model: models.Vendor, as: 'vendor', attributes: ['id', 'name'] }] }] },
          {
            model: models.InventoryQualityInspectionLine,
            as: 'items',
            include: [
              { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
              { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
            ]
          }
        ],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async decideQualityInspectionLine(id, status, decisionNote, actorId) {
      return db.transaction(async (transaction) => {
        const line = await models.InventoryQualityInspectionLine.findByPk(id, {
          include: [{ model: models.InventoryQualityInspection, as: 'inspection' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!line) throw new AppError(404, 'QUALITY_LINE_NOT_FOUND', 'Baris inspeksi QC tidak ditemukan');
        const inspection = await models.InventoryQualityInspection.findByPk(line.inspectionId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!inspection || inspection.status !== 'pending' || line.status !== 'pending') {
          throw new AppError(409, 'QUALITY_INSPECTION_INVALID_STATE', 'Baris inspeksi QC tidak lagi menunggu keputusan');
        }
        if (status === 'rejected' && (!decisionNote || decisionNote.trim().length < 3)) {
          throw new AppError(400, 'QUALITY_REJECTION_NOTE_REQUIRED', 'Alasan penolakan QC wajib diisi minimal 3 karakter');
        }
        if (status === 'accepted') {
          const storage = await models.InventoryLocation.findOne({
            where: { warehouseId: inspection.warehouseId, active: true, locationType: 'storage' },
            order: [['code', 'ASC']],
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!storage) throw new AppError(409, 'QC_STORAGE_LOCATION_MISSING', 'Gudang tidak memiliki lokasi penyimpanan aktif');
          await inventory.transfer({
            fromLocationId: inspection.quarantineLocationId,
            toLocationId: storage.id,
            reference: inspection.purchaseOrderReceiptId,
            notes: `QC accepted: ${inspection.purchaseOrderReceiptId}`,
            allowQuarantine: true,
            lines: [{
              itemType: line.itemType,
              itemId: line.productId ?? line.rawMaterialId,
              quantity: line.quantity,
              serialNumbers: line.serialNumbers ?? []
            }]
          }, actorId, transaction);
        }
        await line.update({
          status,
          decisionNote: decisionNote?.trim() || null,
          decidedBy: actorId,
          decidedAt: new Date()
        }, { transaction });
        const pending = await models.InventoryQualityInspectionLine.count({
          where: { inspectionId: inspection.id, status: 'pending' },
          transaction
        });
        if (pending === 0) {
          await inspection.update({ status: 'completed', completedAt: new Date() }, { transaction });
        }
        return asPlain(await models.InventoryQualityInspection.findByPk(inspection.id, {
          include: [{
            model: models.InventoryQualityInspectionLine,
            as: 'items',
            include: [
              { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
              { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
            ]
          }],
          transaction
        }));
      });
    },

    async listSupplierReturns({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await models.SupplierReturn.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: models.Vendor, as: 'vendor', attributes: ['id', 'name'] },
          {
            model: models.SupplierReturnLine,
            as: 'items',
            include: [
              { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
              { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false }
            ]
          }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createSupplierReturn(input, actorId) {
      return db.transaction(async (transaction) => {
        const vendor = await models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        await validateSupplierReturnItems(input.items, transaction);
        const record = await models.SupplierReturn.create({
          id: idGenerator(),
          vendorId: vendor.id,
          status: 'draft',
          supplierReference: input.supplierReference ?? null,
          reason: input.reason,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
        await models.SupplierReturnLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          supplierReturnId: record.id,
          itemType: line.itemType,
          productId: line.itemType === 'product' ? line.itemId : null,
          rawMaterialId: line.itemType === 'raw-material' ? line.itemId : null,
          quantity: Number(line.quantity).toFixed(3),
          description: line.description ?? null
        })), { transaction });
        return asPlain(await models.SupplierReturn.findByPk(record.id, {
          include: [
            { model: models.Vendor, as: 'vendor', attributes: ['id', 'name'] },
            {
              model: models.SupplierReturnLine,
              as: 'items',
              include: [
                { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
                { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false }
              ]
            }
          ],
          transaction
        }));
      });
    },

    async transitionSupplierReturn(id, status, resolutionNote) {
      return db.transaction(async (transaction) => {
        const record = await models.SupplierReturn.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!record) throw new AppError(404, 'SUPPLIER_RETURN_NOT_FOUND', 'Retur supplier tidak ditemukan');
        const allowed = {
          draft: ['submitted', 'cancelled'],
          submitted: ['shipped', 'cancelled'],
          shipped: ['accepted', 'rejected', 'credited'],
          accepted: [],
          rejected: [],
          credited: [],
          cancelled: []
        };
        if (!allowed[record.status]?.includes(status)) {
          throw new AppError(409, 'SUPPLIER_RETURN_INVALID_STATE', `Status ${status} tidak valid untuk retur ini`);
        }
        if (['accepted', 'rejected', 'credited'].includes(status) &&
            (!resolutionNote || resolutionNote.trim().length < 3)) {
          throw new AppError(400, 'RESOLUTION_NOTE_REQUIRED', 'Catatan hasil supplier wajib diisi minimal 3 karakter');
        }
        await record.update({
          status,
          ...(status === 'shipped' ? { shippedAt: new Date() } : {}),
          ...(['accepted', 'rejected', 'credited'].includes(status)
            ? { resolvedAt: new Date(), resolutionNote }
            : {})
        }, { transaction });
        return asPlain(record);
      });
    },

    async listCycleCountSchedules({ page = 1, limit = 20 } = {}) {
      const result = await models.InventoryCycleCountSchedule.findAndCountAll({
        include: [
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'] },
          { model: models.InventoryCycleCountTask, as: 'tasks', where: { status: { [Op.in]: ['due', 'in_progress'] } }, required: false }
        ],
        order: [['nextDueDate', 'ASC'], ['name', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createCycleCountSchedule(input, actorId) {
      const location = await models.InventoryLocation.findByPk(input.locationId, {
        include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
      });
      if (!location?.active || !location.warehouse?.active) {
        throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi aktif tidak ditemukan');
      }
      return asPlain(await models.InventoryCycleCountSchedule.create({
        id: idGenerator(),
        locationId: location.id,
        name: input.name,
        frequencyDays: input.frequencyDays,
        nextDueDate: input.nextDueDate ?? today(),
        active: true,
        createdBy: actorId
      }));
    },

    async setCycleCountScheduleActive(id, active) {
      const schedule = await models.InventoryCycleCountSchedule.findByPk(id);
      if (!schedule) throw new AppError(404, 'CYCLE_COUNT_SCHEDULE_NOT_FOUND', 'Jadwal cycle count tidak ditemukan');
      await schedule.update({ active });
      return asPlain(schedule);
    },

    async generateCycleCountTask(id) {
      return db.transaction(async (transaction) => {
        const schedule = await models.InventoryCycleCountSchedule.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!schedule?.active) throw new AppError(404, 'CYCLE_COUNT_SCHEDULE_NOT_FOUND', 'Jadwal aktif tidak ditemukan');
        if (schedule.nextDueDate > today()) {
          throw new AppError(409, 'CYCLE_COUNT_NOT_DUE', 'Jadwal cycle count belum jatuh tempo');
        }
        const location = await models.InventoryLocation.findByPk(schedule.locationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }],
          transaction
        });
        if (!location?.active || !location.warehouse?.active) {
          throw new AppError(409, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi jadwal cycle count tidak aktif');
        }
        const task = await models.InventoryCycleCountTask.create({
          id: idGenerator(),
          scheduleId: schedule.id,
          locationId: schedule.locationId,
          dueDate: schedule.nextDueDate,
          status: 'due'
        }, { transaction });
        await schedule.update({ nextDueDate: addDays(today(), schedule.frequencyDays) }, { transaction });
        return asPlain(task);
      });
    },

    async listCycleCountTasks({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await models.InventoryCycleCountTask.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: models.InventoryCycleCountSchedule, as: 'schedule', attributes: ['id', 'name', 'frequencyDays'] },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'] },
          { model: models.InventoryStocktake, as: 'stocktake', attributes: ['id', 'status', 'countDate'], required: false }
        ],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async startCycleCountTask(id) {
      return db.transaction(async (transaction) => {
        const task = await models.InventoryCycleCountTask.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!task) throw new AppError(404, 'CYCLE_COUNT_TASK_NOT_FOUND', 'Tugas cycle count tidak ditemukan');
        if (task.status !== 'due') throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID_STATE', 'Tugas cycle count bukan status jatuh tempo');
        await task.update({ status: 'in_progress' }, { transaction });
        return asPlain(task);
      });
    },

    async listRecallTargets({ page = 1, limit = 20, search = '', type = 'all' } = {}) {
      const typeFilter = type === 'all' ? '' : 'AND target_type = :type';
      const rows = await db.query(
        `WITH targets AS (
           SELECT 'lot'::text AS target_type, l.id AS target_id, l.item_type,
                  COALESCE(p.id, rm.id) AS item_id, COALESCE(p.name, rm.name) AS item_name,
                  COALESCE(p.sku, rm.sku) AS sku, l.lot_number AS identifier,
                  l.expiry_date, l.on_hand AS quantity, l.is_on_hold, l.is_on_hold AS is_directly_held,
                  loc.name AS location_name,
                  w.name AS warehouse_name, l.received_at AS received_at
           FROM inventory_lots l
           LEFT JOIN products p ON l.product_id = p.id
           LEFT JOIN raw_materials rm ON l.raw_material_id = rm.id
           INNER JOIN inventory_locations loc ON l.location_id = loc.id
           INNER JOIN inventory_warehouses w ON loc.warehouse_id = w.id
           WHERE l.on_hand > 0
           UNION ALL
           SELECT 'serial', s.id, s.item_type, COALESCE(p.id, rm.id), COALESCE(p.name, rm.name),
                  COALESCE(p.sku, rm.sku), s.serial_number, l.expiry_date, 1::numeric,
                  (s.is_on_hold OR COALESCE(l.is_on_hold, false)), s.is_on_hold, loc.name, w.name, l.received_at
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
         WHERE (item_name ILIKE :search OR sku ILIKE :search OR identifier ILIKE :search)
           ${typeFilter}
         ORDER BY is_on_hold DESC, received_at ASC, item_name, identifier
         LIMIT :limit OFFSET :offset`,
        {
          replacements: {
            search: `%${search.replace(/[\\%_]/g, '\\$&')}%`,
            ...(type === 'all' ? {} : { type }),
            limit,
            offset: (page - 1) * limit
          },
          type: QueryTypes.SELECT
        }
      );
      return {
        data: rows.map((row) => ({
          targetType: row.target_type,
          targetId: row.target_id,
          itemType: row.item_type,
          itemId: row.item_id,
          itemName: row.item_name,
          sku: row.sku,
          identifier: row.identifier,
          expiryDate: row.expiry_date,
          quantity: row.quantity,
          isOnHold: row.is_on_hold,
          isDirectlyHeld: row.is_directly_held,
          locationName: row.location_name,
          warehouseName: row.warehouse_name,
          receivedAt: row.received_at
        })),
        pagination: { page, limit, total: Number(rows[0]?.total_count ?? 0) }
      };
    },

    async setRecallHold(targetType, id, action, reason, actorId) {
      return db.transaction(async (transaction) => {
        const Model = targetType === 'lot' ? models.InventoryLot : models.InventorySerial;
        const item = await Model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!item) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot atau serial tidak ditemukan');
        if ((targetType === 'lot' && Number(item.onHand) <= 0) ||
            (targetType === 'serial' && item.status !== 'available')) {
          throw new AppError(409, 'RECALL_TARGET_UNAVAILABLE', 'Recall hanya dapat diterapkan pada lot atau serial yang tersedia');
        }
        const hold = action === 'hold';
        if (Boolean(item.isOnHold) === hold) {
          throw new AppError(409, 'RECALL_STATE_UNCHANGED', hold ? 'Lot/serial sudah ditahan' : 'Lot/serial tidak sedang ditahan');
        }
        await item.update({ isOnHold: hold }, { transaction });
        const event = await models.InventoryRecallEvent.create({
          id: idGenerator(),
          lotId: targetType === 'lot' ? item.id : null,
          serialId: targetType === 'serial' ? item.id : null,
          action,
          reason,
          actorId
        }, { transaction });
        return { targetType, targetId: item.id, isOnHold: hold, event: asPlain(event) };
      });
    },

    async traceLot(id) {
      const lot = await models.InventoryLot.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code', 'warehouseId'] },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
      if (!lot) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot tidak ditemukan');
      const siblingLots = await models.InventoryLot.findAll({
        where: {
          itemType: lot.itemType,
          productId: lot.productId,
          rawMaterialId: lot.rawMaterialId,
          lotNumber: lot.lotNumber
        },
        attributes: ['id']
      });
      const movements = await models.InventoryMovement.findAll({
        where: { lotId: { [Op.in]: siblingLots.map((row) => row.id) } },
        include: [
          { model: models.InventoryEvent, as: 'event' },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
          { model: models.InventorySerial, as: 'serial', attributes: ['serialNumber'], required: false }
        ],
        order: [['createdAt', 'ASC']]
      });
      return { lot: asPlain(lot), movements: movements.map(asPlain) };
    },

    async traceSerial(id) {
      const serial = await models.InventorySerial.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
      if (!serial) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Serial tidak ditemukan');
      const movements = await models.InventoryMovement.findAll({
        where: { serialId: id },
        include: [
          { model: models.InventoryEvent, as: 'event' },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] }
        ],
        order: [['createdAt', 'ASC']]
      });
      return { serial: asPlain(serial), movements: movements.map(asPlain) };
    },

    async eligibleFulfillmentSales({ page = 1, limit = 20 } = {}) {
      const [ids, countRows] = await Promise.all([
        db.query(
          `SELECT s.id
           FROM sales s
           WHERE s.status = 'done'
             AND NOT EXISTS (
               SELECT 1 FROM fulfillment_orders f WHERE f.sale_id = s.id
             )
           ORDER BY s.created_at DESC
           LIMIT :limit OFFSET :offset`,
          { replacements: { limit, offset: (page - 1) * limit }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT COUNT(*)::integer AS total
           FROM sales s
           WHERE s.status = 'done'
             AND NOT EXISTS (
               SELECT 1 FROM fulfillment_orders f WHERE f.sale_id = s.id
             )`,
          { type: QueryTypes.SELECT }
        )
      ]);
      const orderedIds = ids.map((row) => row.id);
      if (!orderedIds.length) {
        return { data: [], pagination: { page, limit, total: Number(countRows[0]?.total ?? 0) } };
      }
      const sales = await models.Sale.findAll({
        where: { id: { [Op.in]: orderedIds } },
        include: [{ model: models.SaleItem, as: 'items' }]
      });
      const salesById = new Map(sales.map((sale) => [sale.id, sale]));
      return {
        data: orderedIds.map((id) => salesById.get(id)).filter(Boolean).map(asPlain),
        pagination: { page, limit, total: Number(countRows[0]?.total ?? 0) }
      };
    },

    async listFulfillmentOrders({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await models.FulfillmentOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [{
          model: models.Sale,
          as: 'sale',
          include: [
            { model: models.SaleItem, as: 'items' },
            { model: models.Customer, as: 'customer', attributes: ['id', 'name'], required: false }
          ]
        }],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createFulfillmentOrder(input, actorId) {
      return db.transaction(async (transaction) => {
        const sale = await models.Sale.findByPk(input.saleId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!sale || sale.status !== 'done') {
          throw new AppError(404, 'FULFILLMENT_SALE_NOT_FOUND', 'Transaksi selesai tidak ditemukan');
        }
        const existing = await models.FulfillmentOrder.findOne({
          where: { saleId: sale.id },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (existing) throw new AppError(409, 'FULFILLMENT_ALREADY_EXISTS', 'Transaksi sudah memiliki pesanan fulfillment');
        const order = await models.FulfillmentOrder.create({
          id: idGenerator(),
          saleId: sale.id,
          fulfillmentType: input.fulfillmentType ?? 'delivery',
          status: 'pending',
          recipientName: input.recipientName ?? null,
          deliveryAddress: input.deliveryAddress ?? null,
          pickupLocation: input.pickupLocation ?? null,
          pickupWindowStart: input.pickupWindowStart ?? null,
          pickupWindowEnd: input.pickupWindowEnd ?? null,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
        return asPlain(await models.FulfillmentOrder.findByPk(order.id, {
          include: [{ model: models.Sale, as: 'sale', include: [{ model: models.SaleItem, as: 'items' }] }],
          transaction
        }));
      });
    },

    async transitionFulfillmentOrder(id, input) {
      return db.transaction(async (transaction) => {
        const order = await models.FulfillmentOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        const allowed = order.fulfillmentType === 'pickup'
          ? {
              pending: ['picking', 'cancelled'],
              picking: ['packed', 'cancelled'],
              packed: ['ready', 'cancelled'],
              ready: ['collected'],
              collected: [],
              shipped: [],
              delivered: [],
              cancelled: []
            }
          : {
              pending: ['picking', 'cancelled'],
              picking: ['packed', 'cancelled'],
              packed: ['shipped', 'cancelled'],
              shipped: ['delivered'],
              delivered: [],
              ready: [],
              collected: [],
              cancelled: []
            };
        if (!allowed[order.status]?.includes(input.status)) {
          throw new AppError(409, 'FULFILLMENT_INVALID_STATE', `Status ${input.status} tidak valid untuk pesanan ini`);
        }
        if (input.status === 'shipped' && order.fulfillmentType === 'delivery' &&
            (!input.carrier?.trim() || !input.trackingNumber?.trim())) {
          throw new AppError(400, 'TRACKING_DETAILS_REQUIRED', 'Kurir dan nomor resi wajib sebelum pengiriman');
        }
        const timestamp = new Date();
        await order.update({
          status: input.status,
          ...(input.status === 'picking' ? { pickedAt: timestamp } : {}),
          ...(input.status === 'packed' ? { packedAt: timestamp } : {}),
          ...(input.status === 'shipped'
            ? { shippedAt: timestamp, carrier: input.carrier.trim(), trackingNumber: input.trackingNumber.trim() }
            : {}),
          ...(input.status === 'delivered' || input.status === 'collected' ? { deliveredAt: timestamp } : {})
        }, { transaction });
        return asPlain(order);
      });
    }
  };
}

export const inventoryWorkflowService = createInventoryWorkflowService();
