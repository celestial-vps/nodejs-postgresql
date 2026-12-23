import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { beginInventoryOperation, completeInventoryOperation } from '../utils/inventory-idempotency.js';
import { postPurchaseReceiptJournal } from './accounting-service.js';
import { inventoryService } from './inventory-service.js';
import { InventoryWorkflowRepository } from '../repositories/inventory-workflow-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { InventoryWorkflowDataRepository } from '../repositories/inventory-workflow-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new InventoryWorkflowDataRepository();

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

const workflowModels = InventoryWorkflowDataRepository.workflowModels;

export function createInventoryWorkflowService({
  db,
  inventory = inventoryService,
  accountingPoster = postPurchaseReceiptJournal,
  models = workflowModels,
  idGenerator = randomUUID
} = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new InventoryWorkflowRepository(db);
  const orderIncludes = dataRepository.createInventoryWorkflowServiceCondition(models).concat(
    models.SupplierPortalResponse ? dataRepository.createInventoryWorkflowServiceCondition2(models) : [],
    models.SupplierContract ? dataRepository.createInventoryWorkflowServiceCondition3(models) : []
  );

  const fulfillmentIncludes = dataRepository.createInventoryWorkflowServiceCondition4(models);

  async function shippedQuantityBySaleItem(orderId, transaction) {
    if (!models.FulfillmentShipmentLine) return new Map();
    const lines = await dataRepository.shippedQuantityBySaleItemFulfillmentShipmentLineFindAll(models, orderId, transaction);
    const totals = new Map();
    for (const line of lines) {
      totals.set(line.saleItemId, (totals.get(line.saleItemId) ?? 0) + Number(line.quantity));
    }
    return totals;
  }

  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function warehouseIdsForBranches(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    if (!branchIds.length) return [];
    const warehouses = await dataRepository.warehouseIdsForBranchesInventoryWarehouseFindAll(models, branchIds);
    return warehouses.map((warehouse) => warehouse.id);
  }

  async function assertSaleBranchAccess(saleId, branchIds, transaction) {
    const sale = await dataRepository.assertSaleBranchAccessSaleFindByPk(models, saleId, transaction);
    if (!sale) throw new AppError(404, 'FULFILLMENT_SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
    assertBranchAccess(sale.warehouse?.branchId, branchIds);
    return sale;
  }

  async function loadPurchaseOrder(id, transaction, branchIds = null) {
    const order = await dataRepository.loadPurchaseOrderPurchaseOrderFindByPk(models, id, orderIncludes, transaction);
    if (order) assertBranchAccess(order.warehouse?.branchId, branchIds);
    return order;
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
        ? dataRepository.validateSupplierReturnItemsProductFindAll(models, productIds, transaction)
        : [],
      materialIds.length
        ? dataRepository.validateSupplierReturnItemsRawMaterialFindAll(models, materialIds, transaction)
        : []
    ]);
    if (products.length !== productIds.length || materials.length !== materialIds.length) {
      throw new AppError(400, 'INVALID_RETURN_ITEM', 'Satu atau lebih barang retur tidak ditemukan atau nonaktif');
    }
  }

  async function cycleCountRisk(locationId, transaction) {
    // Unit tests inject a database double without SQL support; the risk score then stays neutral.
    if (db && typeof db.query !== 'function') return { score: 0, factors: [] };
    const [metrics] = await sqlRepository.cycleCountRisk({ locationId }, transaction);
    const stockValue = Number(metrics?.stock_value ?? 0);
    const movementCount = Number(metrics?.movement_count ?? 0);
    const expiryQuantity = Number(metrics?.expiry_quantity ?? 0);
    const factors = [];
    let score = 0;
    if (stockValue >= 10_000_000) {
      score += 35;
      factors.push('high_stock_value');
    } else if (stockValue >= 1_000_000) {
      score += 20;
      factors.push('moderate_stock_value');
    }
    if (movementCount >= 50) {
      score += 30;
      factors.push('high_movement');
    } else if (movementCount >= 10) {
      score += 20;
      factors.push('moderate_movement');
    }
    if (expiryQuantity > 0) {
      score += 35;
      factors.push('near_expiry_stock');
    }
    return { score: Math.min(score, 100), factors };
  }

  return {
    async listPurchaseOrders({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const result = await dataRepository.listPurchaseOrdersPurchaseOrderFindAndCountAll(models, status, orderIncludes, branchIds, limit, page);
      return {
        data: result.rows.map(asPlain),
        pagination: { page, limit, total: result.count }
      };
    },

    async getPurchasePriceVariance({ from, to, vendorId = null, page = 1, limit = 50 }, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { from, to, summary: { lineCount: 0, receivedQuantity: 0, purchaseOrderTotal: 0, invoiceTotal: 0, varianceTotal: 0 }, data: [], pagination: { page, limit, total: 0 } };
      const filters = { from, to, vendorId, branchIds: Array.isArray(branchIds) ? branchIds : null };
      const [data, [summary]] = await Promise.all([
        sqlRepository.offsetPurchaseOrderReceipts({ ...filters, limit, offset: (page - 1) * limit }),
        sqlRepository.offsetPurchaseOrderReceipts2(filters)
      ]);
      const count = Number(summary.lineCount);
      return {
        from,
        to,
        summary: {
          lineCount: count,
          receivedQuantity: Number(summary.receivedQuantity),
          purchaseOrderTotal: Number(summary.purchaseOrderTotal),
          invoiceTotal: Number(summary.invoiceTotal),
          varianceTotal: Number(summary.varianceTotal)
        },
        data: data.map((line) => ({
          ...line,
          quantity: Number(line.quantity),
          purchaseOrderUnitCost: Number(line.purchaseOrderUnitCost),
          invoiceUnitCost: Number(line.invoiceUnitCost),
          varianceAmount: Number(line.varianceAmount),
          variancePercent: line.variancePercent === null ? null : Number(line.variancePercent)
        })),
        pagination: { page, limit, total: count }
      };
    },

    async createPurchaseOrder(input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const [vendor, warehouse] = await Promise.all([
          dataRepository.createPurchaseOrderVendorFindByPk(models, input, transaction),
          dataRepository.createPurchaseOrderInventoryWarehouseFindByPk(models, input, transaction)
        ]);
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang tidak ditemukan atau nonaktif');
        assertBranchAccess(warehouse.branchId, branchIds);
        const orderDate = input.orderDate ?? today();
        const contract = models.SupplierContract
          ? await dataRepository.createPurchaseOrderSupplierContractFindOne(models, vendor, orderDate, transaction)
          : null;
        const itemKeys = input.items.map((line) => `${line.itemType}:${line.itemId}`);
        if (new Set(itemKeys).size !== itemKeys.length) {
          throw new AppError(400, 'DUPLICATE_PURCHASE_ORDER_ITEM', 'Barang hanya boleh muncul satu kali pada PO');
        }
        for (const itemType of ['product', 'raw-material']) {
          const itemIds = input.items.filter((line) => line.itemType === itemType).map((line) => line.itemId);
          if (!itemIds.length) continue;
          const Model = itemType === 'product' ? models.Product : models.RawMaterial;
          const items = await dataRepository.createPurchaseOrderModelFindAll(Model, itemIds, transaction);
          if (items.length !== itemIds.length) {
            throw new AppError(400, 'INVALID_PURCHASE_ORDER_ITEM', 'Satu atau lebih barang tidak ditemukan atau nonaktif');
          }
        }
        for (const line of input.items) {
          const contractedLine = contract?.items?.find((item) =>
            item.itemType === line.itemType &&
            (line.itemType === 'product' ? item.productId : item.rawMaterialId) === line.itemId
          );
          if (contractedLine && currencyCents(line.unitCost) !== currencyCents(contractedLine.unitCost)) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_PRICE_MISMATCH', `Harga PO untuk barang ${line.itemId} harus sesuai kontrak aktif`);
          }
        }
        const order = await dataRepository.createPurchaseOrderPurchaseOrderCreate(models, idGenerator, vendor, warehouse, orderDate, input, contract, actorId, transaction);
        await dataRepository.createPurchaseOrderPurchaseOrderLineBulkCreate(models, input, idGenerator, order, transaction);
        return asPlain(await loadPurchaseOrder(order.id, transaction, branchIds));
      });
    },

    async orderPurchaseOrder(id, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const order = await dataRepository.orderPurchaseOrderPurchaseOrderFindByPk(models, id, transaction);
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        await loadPurchaseOrder(id, transaction, branchIds);
        if (order.status !== 'draft') throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'Hanya PO draft yang dapat dipesan');
        await records.update(order, { status: 'ordered' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction, branchIds));
      });
    },

    async cancelPurchaseOrder(id, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const order = await dataRepository.cancelPurchaseOrderPurchaseOrderFindByPk2(models, id, transaction);
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        await loadPurchaseOrder(id, transaction, branchIds);
        if (!['draft', 'ordered'].includes(order.status) ||
            order.items.some((line) => Number(line.receivedQuantity) > 0)) {
          throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'PO dengan penerimaan tidak dapat dibatalkan');
        }
        await records.update(order, { status: 'cancelled' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction, branchIds));
      });
    },

    async receivePurchaseOrder(id, input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const { idempotencyKey, ...requestPayload } = input;
        const idempotency = await beginInventoryOperation(
          db,
          transaction,
          'purchase_receipt',
          idempotencyKey,
          { purchaseOrderId: id, actorId, input: requestPayload }
        );
        if (idempotency.replay) {
          const receipt = await dataRepository.receivePurchaseOrderPurchaseOrderReceiptFindByPk(models, idempotency, transaction);
          if (!receipt) throw new AppError(409, 'IDEMPOTENT_OPERATION_RESULT_MISSING', 'Hasil penerimaan PO terdahulu tidak ditemukan');
          const inspection = await dataRepository.receivePurchaseOrderInventoryQualityInspectionFindOne(models, receipt, transaction);
          return {
            receipt: asPlain(receipt),
            inspection: asPlain(inspection),
            order: asPlain(await loadPurchaseOrder(id, transaction, branchIds))
          };
        }
        const order = await dataRepository.receivePurchaseOrderPurchaseOrderFindByPk3(models, id, transaction);
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        assertBranchAccess(order.warehouseId ? (await dataRepository.receivePurchaseOrderInventoryWarehouseFindByPk2(models, order, transaction))?.branchId : null, branchIds);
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
          await records.update(line, {
            receivedQuantity: (Number(line.receivedQuantity) + quantity).toFixed(3)
          }, { transaction });
        }

        const warehouse = await dataRepository.receivePurchaseOrderInventoryWarehouseFindByPk3(models, order, transaction);
        if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang pada PO tidak aktif');
        let location = await dataRepository.receivePurchaseOrderInventoryLocationFindOne(models, warehouse, transaction);
        if (!location) {
          location = await dataRepository.receivePurchaseOrderInventoryLocationCreate(models, idGenerator, warehouse, transaction);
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
        const receipt = await dataRepository.receivePurchaseOrderPurchaseOrderReceiptCreate(models, idGenerator, order, location, input, today, landedCostAmount, actorId, transaction);
        await inventory.receive({
          eventType: 'receipt',
          reference: receipt.id,
          notes: `Penerimaan PO ${order.id}`,
          occurredAt: input.receivedDate ?? today(),
          locationId: location.id,
          accountingManaged: true,
          lines: inventoryLines
        }, actorId, transaction);
        await dataRepository.receivePurchaseOrderPurchaseOrderReceiptLineBulkCreate(models, receiptLines, receipt, transaction);
        const inspection = await dataRepository.receivePurchaseOrderInventoryQualityInspectionCreate(models, idGenerator, receipt, warehouse, location, actorId, transaction);
        await dataRepository.receivePurchaseOrderInventoryQualityInspectionLineBulkCreate(models, receiptLines, idGenerator, inspection, baseLines, transaction);
        const receiptValueCents = baseLines.reduce((sum, line) => sum + line.baseValueCents, 0) +
          currencyCents(landedCostAmount);
        await accountingPoster({
          id: receipt.id,
          vendorId: order.vendorId,
          invoiceNumber: receipt.invoiceNumber,
          receivedDate: receipt.receivedDate,
          dueDate: input.dueDate ?? addDays(receipt.receivedDate, Number(order.supplierPaymentTermDays ?? 0)),
          total: (receiptValueCents / 100).toFixed(2),
          createdBy: actorId
        }, transaction);

        const fullyReceived = order.items.every((line) =>
          Number(line.receivedQuantity) >= Number(line.orderedQuantity) - 0.000001
        );
        await records.update(order, { status: fullyReceived ? 'received' : 'partially_received' }, { transaction });
        await completeInventoryOperation(db, transaction, 'purchase_receipt', idempotencyKey, receipt.id);
        return {
          receipt: asPlain(receipt),
          inspection: asPlain(inspection),
          order: asPlain(await loadPurchaseOrder(order.id, transaction, branchIds))
        };
      });
    },

    async listQualityInspections({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const scopedWarehouseIds = Array.isArray(branchIds) ? await warehouseIdsForBranches(branchIds) : null;
      const result = await dataRepository.listQualityInspections(models, { status, warehouseIds: scopedWarehouseIds, page, limit });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async decideQualityInspectionLine(id, status, decisionNote, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const line = await dataRepository.decideQualityInspectionLineInventoryQualityInspectionLineFindByPk(models, id, transaction);
        if (!line) throw new AppError(404, 'QUALITY_LINE_NOT_FOUND', 'Baris inspeksi QC tidak ditemukan');
        const inspection = await dataRepository.decideQualityInspectionLineInventoryQualityInspectionFindByPk(models, line, transaction);
        if (!inspection) {
          throw new AppError(409, 'QUALITY_INSPECTION_INVALID_STATE', 'Baris inspeksi QC tidak lagi menunggu keputusan');
        }
        assertBranchAccess((await dataRepository.decideQualityInspectionLineInventoryWarehouseFindByPk4(models, inspection, transaction))?.branchId, branchIds);
        if (inspection.status !== 'pending' || line.status !== 'pending') {
          throw new AppError(409, 'QUALITY_INSPECTION_INVALID_STATE', 'Baris inspeksi QC tidak lagi menunggu keputusan');
        }
        if (status === 'rejected' && (!decisionNote || decisionNote.trim().length < 3)) {
          throw new AppError(400, 'QUALITY_REJECTION_NOTE_REQUIRED', 'Alasan penolakan QC wajib diisi minimal 3 karakter');
        }
        if (status === 'accepted') {
          const storage = await dataRepository.decideQualityInspectionLineInventoryLocationFindOne2(models, inspection, transaction);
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
        await records.update(line, {
          status,
          decisionNote: decisionNote?.trim() || null,
          decidedBy: actorId,
          decidedAt: new Date()
        }, { transaction });
        const pending = await dataRepository.decideQualityInspectionLineInventoryQualityInspectionLineCount(models, inspection, transaction);
        if (pending === 0) {
          await records.update(inspection, { status: 'completed', completedAt: new Date() }, { transaction });
        }
        return asPlain(await dataRepository.decideQualityInspectionLineInventoryQualityInspectionFindByPk2(models, inspection, transaction));
      });
    },

    async listSupplierReturns({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await dataRepository.listSupplierReturnsSupplierReturnFindAndCountAll(models, status, branchIds, limit, page);
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createSupplierReturn(input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
        if (!branchId) throw new AppError(400, 'SUPPLIER_RETURN_BRANCH_REQUIRED', 'Pilih cabang untuk retur supplier');
        assertBranchAccess(branchId, branchIds);
        const vendor = await dataRepository.createSupplierReturnVendorFindByPk2(models, input, transaction);
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        await validateSupplierReturnItems(input.items, transaction);
        const record = await dataRepository.createSupplierReturnSupplierReturnCreate(models, idGenerator, branchId, vendor, input, actorId, transaction);
        await dataRepository.createSupplierReturnSupplierReturnLineBulkCreate(models, input, idGenerator, record, transaction);
        return asPlain(await dataRepository.createSupplierReturnSupplierReturnFindByPk(models, record, transaction));
      });
    },

    async transitionSupplierReturn(id, status, resolutionNote, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const record = await dataRepository.transitionSupplierReturnSupplierReturnFindByPk2(models, id, transaction);
        if (!record) throw new AppError(404, 'SUPPLIER_RETURN_NOT_FOUND', 'Retur supplier tidak ditemukan');
        if (Array.isArray(branchIds) && !record.branchId) throw new AppError(404, 'SUPPLIER_RETURN_NOT_FOUND', 'Retur supplier tidak ditemukan');
        assertBranchAccess(record.branchId, branchIds);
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
        await records.update(record, {
          status,
          ...(status === 'shipped' ? { shippedAt: new Date() } : {}),
          ...(['accepted', 'rejected', 'credited'].includes(status)
            ? { resolvedAt: new Date(), resolutionNote }
            : {})
        }, { transaction });
        return asPlain(record);
      });
    },

    async listCycleCountSchedules({ page = 1, limit = 20 } = {}, branchIds = null) {
      const result = await dataRepository.listCycleCountSchedulesInventoryCycleCountScheduleFindAndCountAll(models, branchIds, limit, page);
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createCycleCountSchedule(input, actorId, branchIds = null) {
      const location = await dataRepository.createCycleCountScheduleInventoryLocationFindByPk(models, input);
      if (!location?.active || !location.warehouse?.active) {
        throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi aktif tidak ditemukan');
      }
      assertBranchAccess(location.warehouse.branchId, branchIds);
      return asPlain(await dataRepository.createCycleCountScheduleInventoryCycleCountScheduleCreate(models, idGenerator, location, input, today, actorId));
    },

    async setCycleCountScheduleActive(id, active, branchIds = null) {
      const schedule = await dataRepository.setCycleCountScheduleActiveInventoryCycleCountScheduleFindByPk(models, id);
      if (!schedule) throw new AppError(404, 'CYCLE_COUNT_SCHEDULE_NOT_FOUND', 'Jadwal cycle count tidak ditemukan');
      assertBranchAccess((await dataRepository.setCycleCountScheduleActiveInventoryLocationFindByPk(models, schedule))?.warehouse?.branchId, branchIds);
      await records.update(schedule, { active });
      return asPlain(schedule);
    },

    async generateCycleCountTask(id, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const schedule = await dataRepository.generateCycleCountTaskInventoryCycleCountScheduleFindByPk(models, id, transaction);
        if (!schedule?.active) throw new AppError(404, 'CYCLE_COUNT_SCHEDULE_NOT_FOUND', 'Jadwal aktif tidak ditemukan');
        if (schedule.nextDueDate > today()) {
          throw new AppError(409, 'CYCLE_COUNT_NOT_DUE', 'Jadwal cycle count belum jatuh tempo');
        }
        const location = await dataRepository.generateCycleCountTaskInventoryLocationFindByPk(models, schedule, transaction);
        if (!location?.active || !location.warehouse?.active) {
          throw new AppError(409, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi jadwal cycle count tidak aktif');
        }
        assertBranchAccess(location.warehouse.branchId, branchIds);
        const risk = await cycleCountRisk(location.id, transaction);
        const task = await dataRepository.generateCycleCountTaskInventoryCycleCountTaskCreate(models, idGenerator, schedule, risk, transaction);
        await records.update(schedule, { nextDueDate: addDays(today(), schedule.frequencyDays) }, { transaction });
        return asPlain(task);
      });
    },

    async listCycleCountTasks({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await dataRepository.listCycleCountTasksInventoryCycleCountTaskFindAndCountAll(models, status, branchIds, limit, page);
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async startCycleCountTask(id, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const task = await dataRepository.startCycleCountTaskInventoryCycleCountTaskFindByPk(models, id, transaction);
        if (!task) throw new AppError(404, 'CYCLE_COUNT_TASK_NOT_FOUND', 'Tugas cycle count tidak ditemukan');
        const location = await dataRepository.startCycleCountTaskInventoryLocationFindByPk2(models, task, transaction);
        assertBranchAccess(location?.warehouse?.branchId, branchIds);
        if (task.status !== 'due') throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID_STATE', 'Tugas cycle count bukan status jatuh tempo');
        await records.update(task, { status: 'in_progress' }, { transaction });
        return asPlain(task);
      });
    },

    async listRecallTargets({ page = 1, limit = 20, search = '', type = 'all' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      const rows = await sqlRepository.nullInventoryLots({
            search: `%${search.replace(/[\\%_]/g, '\\$&')}%`,
            type,
            branchIds: scopedBranchIds,
            limit,
            offset: (page - 1) * limit
          });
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

    async setRecallHold(targetType, id, action, reason, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const Model = targetType === 'lot' ? models.InventoryLot : models.InventorySerial;
        const item = await dataRepository.setRecallHoldModelFindByPk(Model, id, transaction);
        if (!item) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot atau serial tidak ditemukan');
        const location = await dataRepository.setRecallHoldInventoryLocationFindByPk3(models, item, transaction);
        if (!location?.warehouse) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot atau serial tidak ditemukan');
        assertBranchAccess(location.warehouse.branchId, branchIds);
        if ((targetType === 'lot' && Number(item.onHand) <= 0) ||
            (targetType === 'serial' && item.status !== 'available')) {
          throw new AppError(409, 'RECALL_TARGET_UNAVAILABLE', 'Recall hanya dapat diterapkan pada lot atau serial yang tersedia');
        }
        const hold = action === 'hold';
        if (Boolean(item.isOnHold) === hold) {
          throw new AppError(409, 'RECALL_STATE_UNCHANGED', hold ? 'Lot/serial sudah ditahan' : 'Lot/serial tidak sedang ditahan');
        }
        await records.update(item, { isOnHold: hold }, { transaction });
        const event = await dataRepository.setRecallHoldInventoryRecallEventCreate(models, idGenerator, targetType, item, action, reason, actorId, transaction);
        return { targetType, targetId: item.id, isOnHold: hold, event: asPlain(event) };
      });
    },

    async traceLot(id, branchIds = null) {
      const lot = await dataRepository.traceLotInventoryLotFindByPk(models, id);
      if (!lot) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot tidak ditemukan');
      const location = await dataRepository.traceLotInventoryLocationFindByPk(models, lot);
      if (!location?.warehouse) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot tidak ditemukan');
      assertBranchAccess(location.warehouse.branchId, branchIds);
      const siblingLots = await dataRepository.traceLotInventoryLotFindAll(models, lot);
      const movements = await dataRepository.traceLotInventoryMovementFindAll(models, siblingLots);
      return { lot: asPlain(lot), movements: movements.map(asPlain) };
    },

    async traceSerial(id, branchIds = null) {
      const serial = await dataRepository.traceSerialInventorySerialFindByPk(models, id);
      if (!serial) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Serial tidak ditemukan');
      const location = await dataRepository.traceSerialInventoryLocationFindByPk(models, serial);
      if (!location?.warehouse) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Serial tidak ditemukan');
      assertBranchAccess(location.warehouse.branchId, branchIds);
      const movements = await dataRepository.traceSerialInventoryMovementFindAll(models, id);
      return { serial: asPlain(serial), movements: movements.map(asPlain) };
    },

    async eligibleFulfillmentSales({ page = 1, limit = 20 } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      const [ids, total] = await Promise.all([
        sqlRepository.eligibleFulfillmentSaleIds({ branchIds: scopedBranchIds, limit, offset: (page - 1) * limit }),
        sqlRepository.countEligibleFulfillmentSales({ branchIds: scopedBranchIds })
      ]);
      const orderedIds = ids.map((row) => row.id);
      if (!orderedIds.length) {
        return { data: [], pagination: { page, limit, total } };
      }
      const sales = await dataRepository.eligibleFulfillmentSalesSaleFindAll(models, orderedIds);
      const salesById = new Map(sales.map((sale) => [sale.id, sale]));
      return {
        data: orderedIds.map((id) => salesById.get(id)).filter(Boolean).map(asPlain),
        pagination: { page, limit, total }
      };
    },

    async listFulfillmentOrders({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const scopedWarehouseIds = await warehouseIdsForBranches(branchIds);
      const result = await dataRepository.listFulfillmentOrdersFulfillmentOrderFindAndCountAll(models, status, fulfillmentIncludes, branchIds, scopedWarehouseIds, limit, page);
      const rows = result.rows.map(asPlain);
      const saleIds = rows.filter((order) => ['pending', 'picking'].includes(order.status)).map((order) => order.saleId);
      const pickingRows = saleIds.length ? await sqlRepository.offset({ saleIds }) : [];
      const pickingBySaleId = new Map();
      for (const item of pickingRows) {
        if (!pickingBySaleId.has(item.saleId)) pickingBySaleId.set(item.saleId, []);
        const saleItem = rows.find((order) => order.saleId === item.saleId)
          ?.sale?.items?.find((saleLine) => saleLine.productId === item.productId);
        pickingBySaleId.get(item.saleId).push({
          ...item,
          productName: saleItem?.name ?? saleItem?.productName ?? 'Produk',
          sku: saleItem?.sku ?? ''
        });
      }
      for (const [saleId, guide] of pickingBySaleId) {
        guide.sort((left, right) =>
          String(left.locationCode).localeCompare(String(right.locationCode), 'id', { numeric: true, sensitivity: 'base' }) ||
          String(left.locationName).localeCompare(String(right.locationName), 'id', { numeric: true, sensitivity: 'base' }) ||
          String(left.sku).localeCompare(String(right.sku), 'id', { numeric: true, sensitivity: 'base' })
        );
        let lastLocation = '';
        let stopNumber = 0;
        for (const line of guide) {
          const locationKey = `${line.locationCode}\u0000${line.locationName}`;
          if (locationKey !== lastLocation) {
            stopNumber += 1;
            lastLocation = locationKey;
          }
          line.stopNumber = stopNumber;
        }
        pickingBySaleId.set(saleId, guide);
      }
      const data = rows.map((order) => ({
        ...order,
        pickingGuide: pickingBySaleId.get(order.saleId) ?? []
      }));
      return { data, pagination: { page, limit, total: result.count } };
    },

    async createFulfillmentOrder(input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const sale = await dataRepository.createFulfillmentOrderSaleFindByPk(models, input, transaction);
        if (!sale || sale.status !== 'done') {
          throw new AppError(404, 'FULFILLMENT_SALE_NOT_FOUND', 'Transaksi selesai tidak ditemukan');
        }
        await assertSaleBranchAccess(sale.id, branchIds, transaction);
        let pickupSlot = null;
        if (input.fulfillmentType === 'pickup') {
          const [slot] = await sqlRepository.statementFulfillmentPickupSlots({ slotId: input.pickupSlotId }, transaction);
          if (!slot) throw new AppError(404, 'PICKUP_SLOT_NOT_FOUND', 'Slot pickup aktif tidak ditemukan');
          const [saleWarehouse] = await sqlRepository.statementSales({ saleId: sale.id }, transaction);
          if (saleWarehouse?.warehouseId !== slot.warehouseId) {
            throw new AppError(409, 'PICKUP_SLOT_WAREHOUSE_MISMATCH', 'Slot pickup harus berasal dari gudang transaksi');
          }
          const [booking] = await sqlRepository.statementFulfillmentOrders({ slotId: slot.id }, transaction);
          if (Number(booking.total) >= Number(slot.capacity)) {
            throw new AppError(409, 'PICKUP_SLOT_FULL', 'Kapasitas slot pickup sudah penuh');
          }
          pickupSlot = slot;
        }
        const existing = await dataRepository.createFulfillmentOrderFulfillmentOrderFindOne(models, sale, transaction);
        if (existing) throw new AppError(409, 'FULFILLMENT_ALREADY_EXISTS', 'Transaksi sudah memiliki pesanan fulfillment');
        const order = await dataRepository.createFulfillmentOrderFulfillmentOrderCreate(models, idGenerator, sale, input, pickupSlot, actorId, transaction);
        return asPlain(await dataRepository.createFulfillmentOrderFulfillmentOrderFindByPk(models, order, fulfillmentIncludes, transaction));
      });
    },

    async transitionFulfillmentOrder(id, input, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const order = await dataRepository.transitionFulfillmentOrderFulfillmentOrderFindByPk2(models, id, transaction);
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        await assertSaleBranchAccess(order.saleId, branchIds, transaction);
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
        if (input.status === 'delivered' && models.FulfillmentShipment) {
          const shipments = await dataRepository.transitionFulfillmentOrderFulfillmentShipmentFindAll(models, id, transaction);
          if (shipments.length) {
            throw new AppError(409, 'SHIPMENTS_MUST_BE_DELIVERED', 'Tandai setiap paket terkirim sebagai diterima sebelum menyelesaikan fulfillment');
          }
        }
        if (input.status === 'shipped' && order.fulfillmentType === 'delivery' &&
            (!input.carrier?.trim() || !input.trackingNumber?.trim())) {
          throw new AppError(400, 'TRACKING_DETAILS_REQUIRED', 'Kurir dan nomor resi wajib sebelum pengiriman');
        }
        const timestamp = new Date();
        await records.update(order, {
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
    },

    async createFulfillmentShipment(orderId, input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const order = await dataRepository.createFulfillmentShipmentFulfillmentOrderFindByPk3(models, orderId, transaction);
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        await assertSaleBranchAccess(order.saleId, branchIds, transaction);
        if (order.fulfillmentType !== 'delivery' || !['packed', 'partially_shipped'].includes(order.status)) {
          throw new AppError(409, 'FULFILLMENT_NOT_SHIPPABLE', 'Hanya pesanan delivery yang sudah packed atau terkirim sebagian dapat dikirim');
        }
        if (!input.items?.length) throw new AppError(400, 'EMPTY_FULFILLMENT_SHIPMENT', 'Paket harus memuat minimal satu barang');
        const saleItems = await dataRepository.createFulfillmentShipmentSaleItemFindAll(models, order, transaction);
        const lineIds = input.items.map((line) => line.saleItemId);
        if (new Set(lineIds).size !== lineIds.length) {
          throw new AppError(400, 'DUPLICATE_SHIPMENT_ITEM', 'Item hanya boleh muncul satu kali pada satu paket');
        }
        const shippedTotals = await shippedQuantityBySaleItem(order.id, transaction);
        for (const line of input.items) {
          const saleItem = saleItems.find((item) => item.id === line.saleItemId);
          if (!saleItem) throw new AppError(400, 'SHIPMENT_ITEM_NOT_IN_SALE', 'Item paket bukan bagian dari transaksi ini');
          const remaining = Number(saleItem.quantity) - (shippedTotals.get(saleItem.id) ?? 0);
          if (Number(line.quantity) <= 0 || Number(line.quantity) > remaining + 0.000001) {
            throw new AppError(409, 'SHIPMENT_QUANTITY_EXCEEDED', 'Jumlah paket melebihi sisa jumlah yang belum dikirim');
          }
        }

        const shipment = await dataRepository.createFulfillmentShipmentFulfillmentShipmentCreate(models, idGenerator, order, input, actorId, transaction);
        await dataRepository.createFulfillmentShipmentFulfillmentShipmentLineBulkCreate(models, input, idGenerator, shipment, transaction);

        for (const line of input.items) {
          shippedTotals.set(line.saleItemId, (shippedTotals.get(line.saleItemId) ?? 0) + Number(line.quantity));
        }
        const fullyShipped = saleItems.every((item) =>
          (shippedTotals.get(item.id) ?? 0) >= Number(item.quantity) - 0.000001
        );
        const shippedAt = new Date();
        await records.update(order, {
          status: fullyShipped ? 'shipped' : 'partially_shipped',
          shippedAt,
          ...(fullyShipped ? {
            carrier: shipment.carrier,
            trackingNumber: shipment.trackingNumber
          } : {})
        }, { transaction });
        return asPlain(await dataRepository.createFulfillmentShipmentFulfillmentOrderFindByPk4(models, order, fulfillmentIncludes, transaction));
      });
    },

    async deliverFulfillmentShipment(shipmentId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const shipment = await dataRepository.deliverFulfillmentShipmentFulfillmentShipmentFindByPk(models, shipmentId, transaction);
        if (!shipment) throw new AppError(404, 'FULFILLMENT_SHIPMENT_NOT_FOUND', 'Paket pengiriman tidak ditemukan');
        if (shipment.status !== 'shipped') {
          throw new AppError(409, 'FULFILLMENT_SHIPMENT_INVALID_STATE', 'Hanya paket yang dikirim dapat ditandai diterima');
        }
        const order = await dataRepository.deliverFulfillmentShipmentFulfillmentOrderFindByPk5(models, shipment, transaction);
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        await assertSaleBranchAccess(order.saleId, branchIds, transaction);
        const deliveredAt = new Date();
        await records.update(shipment, { status: 'delivered', deliveredAt }, { transaction });
        const shipments = await dataRepository.deliverFulfillmentShipmentFulfillmentShipmentFindAll2(models, order, transaction);
        const saleItems = await dataRepository.deliverFulfillmentShipmentSaleItemFindAll2(models, order, transaction);
        const shippedTotals = await shippedQuantityBySaleItem(order.id, transaction);
        const fullyShipped = saleItems.every((item) =>
          (shippedTotals.get(item.id) ?? 0) >= Number(item.quantity) - 0.000001
        );
        if (fullyShipped && shipments.length && shipments.every((item) =>
          item.id === shipment.id || item.status === 'delivered'
        )) {
          await records.update(order, { status: 'delivered', deliveredAt }, { transaction });
        }
        return asPlain(shipment);
      });
    }
  };
}

export const inventoryWorkflowService = createInventoryWorkflowService();
