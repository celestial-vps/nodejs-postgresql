import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  FulfillmentOrder,
  FulfillmentShipment,
  FulfillmentShipmentLine,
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
  SupplierContract,
  SupplierContractLine,
  SupplierPortalResponse,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { beginInventoryOperation, completeInventoryOperation } from '../utils/inventory-idempotency.js';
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
  FulfillmentShipment,
  FulfillmentShipmentLine,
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
  SupplierContract,
  SupplierContractLine,
  SupplierPortalResponse,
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
    { model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'code', 'name', 'branchId'] },
    {
      model: models.PurchaseOrderLine,
      as: 'items',
      include: [
        { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false },
        { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit', 'trackingMode'], required: false }
      ]
    },
    { model: models.PurchaseOrderReceipt, as: 'receipts', include: [{ model: models.PurchaseOrderReceiptLine, as: 'items' }] }
  ].concat(
    models.SupplierPortalResponse ? [
      { model: models.SupplierPortalResponse, as: 'supplierResponse', required: false }
    ] : [],
    models.SupplierContract ? [
      { model: models.SupplierContract, as: 'supplierContract', attributes: ['id', 'contractNumber', 'paymentTermDays'] }
    ] : []
  );

  const fulfillmentIncludes = [{
    model: models.Sale,
    as: 'sale',
    include: [
      { model: models.SaleItem, as: 'items' },
      { model: models.Customer, as: 'customer', attributes: ['id', 'name', 'phone'], required: false }
    ]
  }, ...(models.FulfillmentShipment ? [{
    model: models.FulfillmentShipment,
    as: 'shipments',
    include: [{
      model: models.FulfillmentShipmentLine,
      as: 'items',
      include: [{ model: models.SaleItem, as: 'saleItem' }]
    }]
  }] : [])];

  async function shippedQuantityBySaleItem(orderId, transaction) {
    if (!models.FulfillmentShipmentLine) return new Map();
    const lines = await models.FulfillmentShipmentLine.findAll({
      attributes: ['saleItemId', 'quantity'],
      include: [{
        model: models.FulfillmentShipment,
        as: 'shipment',
        attributes: [],
        where: { fulfillmentOrderId: orderId, status: { [Op.ne]: 'cancelled' } },
        required: true
      }],
      transaction
    });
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
    const warehouses = await models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
    return warehouses.map((warehouse) => warehouse.id);
  }

  async function assertSaleBranchAccess(saleId, branchIds, transaction) {
    const sale = await models.Sale.findByPk(saleId, {
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'branchId'], required: false }],
      transaction
    });
    if (!sale) throw new AppError(404, 'FULFILLMENT_SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
    assertBranchAccess(sale.warehouse?.branchId, branchIds);
    return sale;
  }

  async function loadPurchaseOrder(id, transaction, branchIds = null) {
    const order = await models.PurchaseOrder.findByPk(id, {
      include: orderIncludes,
      transaction
    });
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

  async function cycleCountRisk(locationId, transaction) {
    if (typeof db.query !== 'function') return { score: 0, factors: [] };
    const [metrics] = await db.query(`
      SELECT
        (SELECT COALESCE(SUM(on_hand * average_cost), 0)::numeric
         FROM inventory_balances WHERE location_id = :locationId) AS stock_value,
        (SELECT COUNT(*)::integer FROM inventory_movements
         WHERE location_id = :locationId
           AND created_at >= CURRENT_DATE - INTERVAL '90 days') AS movement_count,
        (SELECT COALESCE(SUM(on_hand), 0)::numeric FROM inventory_lots
         WHERE location_id = :locationId AND on_hand > 0
           AND expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days') AS expiry_quantity
    `, { replacements: { locationId }, transaction, type: QueryTypes.SELECT });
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
      const result = await models.PurchaseOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: orderIncludes.map((include) => include.as === 'warehouse' && Array.isArray(branchIds)
          ? { ...include, where: { branchId: { [Op.in]: branchIds } }, required: true }
          : include),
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

    async getPurchasePriceVariance({ from, to, vendorId = null, page = 1, limit = 50 }, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { from, to, summary: { lineCount: 0, receivedQuantity: 0, purchaseOrderTotal: 0, invoiceTotal: 0, varianceTotal: 0 }, data: [], pagination: { page, limit, total: 0 } };
      const replacements = { from, to, vendorId, limit, offset: (page - 1) * limit, branchIds: Array.isArray(branchIds) ? branchIds : null };
      const filter = `
        r.received_date >= :from
        AND r.received_date <= :to
        AND (:vendorId IS NULL OR po.vendor_id = :vendorId)
        AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
      `;
      const [data, [summary]] = await Promise.all([
        db.query(`
          SELECT
            r.id AS "receiptId",
            r.purchase_order_id AS "purchaseOrderId",
            r.received_date AS "receivedDate",
            r.invoice_number AS "invoiceNumber",
            v.id AS "vendorId",
            v.name AS "vendorName",
            rl.id AS "receiptLineId",
            pol.id AS "purchaseOrderLineId",
            COALESCE(p.sku, rm.sku) AS sku,
            COALESCE(p.name, rm.name) AS "itemName",
            rl.quantity::text AS quantity,
            pol.unit_cost::text AS "purchaseOrderUnitCost",
            rl.base_unit_cost::text AS "invoiceUnitCost",
            ((rl.base_unit_cost - pol.unit_cost) * rl.quantity)::numeric(14, 2)::text AS "varianceAmount",
            CASE WHEN pol.unit_cost = 0 THEN NULL
              ELSE (((rl.base_unit_cost - pol.unit_cost) / pol.unit_cost) * 100)::numeric(9, 2)::text
            END AS "variancePercent"
          FROM purchase_order_receipts r
          JOIN purchase_orders po ON po.id = r.purchase_order_id
          JOIN inventory_warehouses w ON w.id = po.warehouse_id
          JOIN vendors v ON v.id = po.vendor_id
          JOIN purchase_order_receipt_lines rl ON rl.receipt_id = r.id
          JOIN purchase_order_lines pol ON pol.id = rl.purchase_order_line_id
          LEFT JOIN products p ON p.id = pol.product_id
          LEFT JOIN raw_materials rm ON rm.id = pol.raw_material_id
          WHERE ${filter}
          ORDER BY r.received_date DESC, r.id, rl.id
          LIMIT :limit OFFSET :offset
        `, { replacements, type: QueryTypes.SELECT }),
        db.query(`
          SELECT
            COUNT(*)::integer AS "lineCount",
            COALESCE(SUM(rl.quantity), 0)::text AS "receivedQuantity",
            COALESCE(SUM(rl.quantity * pol.unit_cost), 0)::numeric(16, 2)::text AS "purchaseOrderTotal",
            COALESCE(SUM(rl.quantity * rl.base_unit_cost), 0)::numeric(16, 2)::text AS "invoiceTotal",
            COALESCE(SUM(rl.quantity * (rl.base_unit_cost - pol.unit_cost)), 0)::numeric(16, 2)::text AS "varianceTotal"
          FROM purchase_order_receipts r
          JOIN purchase_orders po ON po.id = r.purchase_order_id
          JOIN inventory_warehouses w ON w.id = po.warehouse_id
          JOIN purchase_order_receipt_lines rl ON rl.receipt_id = r.id
          JOIN purchase_order_lines pol ON pol.id = rl.purchase_order_line_id
          WHERE ${filter}
        `, { replacements, type: QueryTypes.SELECT })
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
      return db.transaction(async (transaction) => {
        const [vendor, warehouse] = await Promise.all([
          models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE }),
          models.InventoryWarehouse.findByPk(input.warehouseId, { transaction, lock: transaction.LOCK.UPDATE })
        ]);
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang tidak ditemukan atau nonaktif');
        assertBranchAccess(warehouse.branchId, branchIds);
        const orderDate = input.orderDate ?? today();
        const contract = models.SupplierContract
          ? await models.SupplierContract.findOne({
              where: {
                vendorId: vendor.id,
                status: 'active',
                startDate: { [Op.lte]: orderDate },
                endDate: { [Op.gte]: orderDate }
              },
              include: [{ model: models.SupplierContractLine, as: 'items' }],
              transaction
            })
          : null;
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
        for (const line of input.items) {
          const contractedLine = contract?.items?.find((item) =>
            item.itemType === line.itemType &&
            (line.itemType === 'product' ? item.productId : item.rawMaterialId) === line.itemId
          );
          if (contractedLine && currencyCents(line.unitCost) !== currencyCents(contractedLine.unitCost)) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_PRICE_MISMATCH', `Harga PO untuk barang ${line.itemId} harus sesuai kontrak aktif`);
          }
        }
        const order = await models.PurchaseOrder.create({
          id: idGenerator(),
          vendorId: vendor.id,
          warehouseId: warehouse.id,
          status: 'draft',
          orderDate,
          expectedDate: input.expectedDate ?? null,
          supplierContractId: contract?.id ?? null,
          supplierPaymentTermDays: contract?.paymentTermDays ?? null,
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
        return asPlain(await loadPurchaseOrder(order.id, transaction, branchIds));
      });
    },

    async orderPurchaseOrder(id, branchIds = null) {
      return db.transaction(async (transaction) => {
        const order = await models.PurchaseOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        await loadPurchaseOrder(id, transaction, branchIds);
        if (order.status !== 'draft') throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'Hanya PO draft yang dapat dipesan');
        await order.update({ status: 'ordered' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction, branchIds));
      });
    },

    async cancelPurchaseOrder(id, branchIds = null) {
      return db.transaction(async (transaction) => {
        const order = await models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.PurchaseOrder }
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        await loadPurchaseOrder(id, transaction, branchIds);
        if (!['draft', 'ordered'].includes(order.status) ||
            order.items.some((line) => Number(line.receivedQuantity) > 0)) {
          throw new AppError(409, 'PURCHASE_ORDER_INVALID_STATE', 'PO dengan penerimaan tidak dapat dibatalkan');
        }
        await order.update({ status: 'cancelled' }, { transaction });
        return asPlain(await loadPurchaseOrder(id, transaction, branchIds));
      });
    },

    async receivePurchaseOrder(id, input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const { idempotencyKey, ...requestPayload } = input;
        const idempotency = await beginInventoryOperation(
          db,
          transaction,
          'purchase_receipt',
          idempotencyKey,
          { purchaseOrderId: id, actorId, input: requestPayload }
        );
        if (idempotency.replay) {
          const receipt = await models.PurchaseOrderReceipt.findByPk(idempotency.entityId, { transaction });
          if (!receipt) throw new AppError(409, 'IDEMPOTENT_OPERATION_RESULT_MISSING', 'Hasil penerimaan PO terdahulu tidak ditemukan');
          const inspection = await models.InventoryQualityInspection.findOne({
            where: { purchaseOrderReceiptId: receipt.id },
            transaction
          });
          return {
            receipt: asPlain(receipt),
            inspection: asPlain(inspection),
            order: asPlain(await loadPurchaseOrder(id, transaction, branchIds))
          };
        }
        const order = await models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.PurchaseOrder }
        });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        assertBranchAccess(order.warehouseId ? (await models.InventoryWarehouse.findByPk(order.warehouseId, { transaction }))?.branchId : null, branchIds);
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
          evidenceUrls: input.evidenceUrls ?? [],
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
          dueDate: input.dueDate ?? addDays(receipt.receivedDate, Number(order.supplierPaymentTermDays ?? 0)),
          total: (receiptValueCents / 100).toFixed(2),
          createdBy: actorId
        }, transaction);

        const fullyReceived = order.items.every((line) =>
          Number(line.receivedQuantity) >= Number(line.orderedQuantity) - 0.000001
        );
        await order.update({ status: fullyReceived ? 'received' : 'partially_received' }, { transaction });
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
      const result = await models.InventoryQualityInspection.findAndCountAll({
        where: { ...(status === 'all' ? {} : { status }), ...(Array.isArray(branchIds) ? { warehouseId: { [Op.in]: await warehouseIdsForBranches(branchIds) } } : {}) },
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

    async decideQualityInspectionLine(id, status, decisionNote, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const line = await models.InventoryQualityInspectionLine.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.InventoryQualityInspectionLine }
        });
        if (!line) throw new AppError(404, 'QUALITY_LINE_NOT_FOUND', 'Baris inspeksi QC tidak ditemukan');
        const inspection = await models.InventoryQualityInspection.findByPk(line.inspectionId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!inspection) {
          throw new AppError(409, 'QUALITY_INSPECTION_INVALID_STATE', 'Baris inspeksi QC tidak lagi menunggu keputusan');
        }
        assertBranchAccess((await models.InventoryWarehouse.findByPk(inspection.warehouseId, { transaction }))?.branchId, branchIds);
        if (inspection.status !== 'pending' || line.status !== 'pending') {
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

    async listSupplierReturns({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await models.SupplierReturn.findAndCountAll({
        where: { ...(status === 'all' ? {} : { status }), ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}) },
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

    async createSupplierReturn(input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
        if (!branchId) throw new AppError(400, 'SUPPLIER_RETURN_BRANCH_REQUIRED', 'Pilih cabang untuk retur supplier');
        assertBranchAccess(branchId, branchIds);
        const vendor = await models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor tidak ditemukan atau nonaktif');
        await validateSupplierReturnItems(input.items, transaction);
        const record = await models.SupplierReturn.create({
          id: idGenerator(),
          branchId,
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

    async transitionSupplierReturn(id, status, resolutionNote, branchIds = null) {
      return db.transaction(async (transaction) => {
        const record = await models.SupplierReturn.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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

    async listCycleCountSchedules({ page = 1, limit = 20 } = {}, branchIds = null) {
      const result = await models.InventoryCycleCountSchedule.findAndCountAll({
        include: [
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }] } : {}) },
          { model: models.InventoryCycleCountTask, as: 'tasks', where: { status: { [Op.in]: ['due', 'in_progress'] } }, required: false }
        ],
        order: [['nextDueDate', 'ASC'], ['name', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async createCycleCountSchedule(input, actorId, branchIds = null) {
      const location = await models.InventoryLocation.findByPk(input.locationId, {
        include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
      });
      if (!location?.active || !location.warehouse?.active) {
        throw new AppError(404, 'INVENTORY_LOCATION_NOT_FOUND', 'Lokasi aktif tidak ditemukan');
      }
      assertBranchAccess(location.warehouse.branchId, branchIds);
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

    async setCycleCountScheduleActive(id, active, branchIds = null) {
      const schedule = await models.InventoryCycleCountSchedule.findByPk(id);
      if (!schedule) throw new AppError(404, 'CYCLE_COUNT_SCHEDULE_NOT_FOUND', 'Jadwal cycle count tidak ditemukan');
      assertBranchAccess((await models.InventoryLocation.findByPk(schedule.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] }))?.warehouse?.branchId, branchIds);
      await schedule.update({ active });
      return asPlain(schedule);
    },

    async generateCycleCountTask(id, branchIds = null) {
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
        assertBranchAccess(location.warehouse.branchId, branchIds);
        const risk = await cycleCountRisk(location.id, transaction);
        const task = await models.InventoryCycleCountTask.create({
          id: idGenerator(),
          scheduleId: schedule.id,
          locationId: schedule.locationId,
          dueDate: schedule.nextDueDate,
          status: 'due',
          riskScore: risk.score,
          riskFactors: risk.factors
        }, { transaction });
        await schedule.update({ nextDueDate: addDays(today(), schedule.frequencyDays) }, { transaction });
        return asPlain(task);
      });
    },

    async listCycleCountTasks({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const result = await models.InventoryCycleCountTask.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: [
          { model: models.InventoryCycleCountSchedule, as: 'schedule', attributes: ['id', 'name', 'frequencyDays'] },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }] } : {}) },
          { model: models.InventoryStocktake, as: 'stocktake', attributes: ['id', 'status', 'countDate'], required: false }
        ],
        order: [['riskScore', 'DESC'], ['dueDate', 'ASC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(asPlain), pagination: { page, limit, total: result.count } };
    },

    async startCycleCountTask(id, branchIds = null) {
      return db.transaction(async (transaction) => {
        const task = await models.InventoryCycleCountTask.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!task) throw new AppError(404, 'CYCLE_COUNT_TASK_NOT_FOUND', 'Tugas cycle count tidak ditemukan');
        const location = await models.InventoryLocation.findByPk(task.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction });
        assertBranchAccess(location?.warehouse?.branchId, branchIds);
        if (task.status !== 'due') throw new AppError(409, 'CYCLE_COUNT_TASK_INVALID_STATE', 'Tugas cycle count bukan status jatuh tempo');
        await task.update({ status: 'in_progress' }, { transaction });
        return asPlain(task);
      });
    },

    async listRecallTargets({ page = 1, limit = 20, search = '', type = 'all' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      const typeFilter = type === 'all' ? '' : 'AND target_type = $type';
      const branchFilter = scopedBranchIds !== null ? 'AND branch_id = ANY(CAST($branchIds AS uuid[]))' : '';
      const rows = await db.query(
        `WITH targets AS (
           SELECT 'lot'::text AS target_type, l.id AS target_id, l.item_type,
                  COALESCE(p.id, rm.id) AS item_id, COALESCE(p.name, rm.name) AS item_name,
                  COALESCE(p.sku, rm.sku) AS sku, l.lot_number AS identifier,
                  l.expiry_date, l.on_hand AS quantity, l.is_on_hold, l.is_on_hold AS is_directly_held,
                  loc.name AS location_name,
                  w.name AS warehouse_name, l.received_at AS received_at, w.branch_id
           FROM inventory_lots l
           LEFT JOIN products p ON l.product_id = p.id
           LEFT JOIN raw_materials rm ON l.raw_material_id = rm.id
           INNER JOIN inventory_locations loc ON l.location_id = loc.id
           INNER JOIN inventory_warehouses w ON loc.warehouse_id = w.id
           WHERE l.on_hand > 0
           UNION ALL
           SELECT 'serial', s.id, s.item_type, COALESCE(p.id, rm.id), COALESCE(p.name, rm.name),
                  COALESCE(p.sku, rm.sku), s.serial_number, l.expiry_date, 1::numeric,
                  (s.is_on_hold OR COALESCE(l.is_on_hold, false)), s.is_on_hold, loc.name, w.name, l.received_at, w.branch_id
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
         WHERE (item_name ILIKE $search OR sku ILIKE $search OR identifier ILIKE $search)
           ${branchFilter}
           ${typeFilter}
         ORDER BY is_on_hold DESC, received_at ASC, item_name, identifier
         LIMIT $limit OFFSET $offset`,
        {
          bind: {
            search: `%${search.replace(/[\\%_]/g, '\\$&')}%`,
            ...(type === 'all' ? {} : { type }),
            ...(scopedBranchIds !== null ? { branchIds: scopedBranchIds } : {}),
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

    async setRecallHold(targetType, id, action, reason, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const Model = targetType === 'lot' ? models.InventoryLot : models.InventorySerial;
        const item = await Model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!item) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot atau serial tidak ditemukan');
        const location = await models.InventoryLocation.findByPk(item.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction });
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

    async traceLot(id, branchIds = null) {
      const lot = await models.InventoryLot.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code', 'warehouseId'] },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
      if (!lot) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot tidak ditemukan');
      const location = await models.InventoryLocation.findByPk(lot.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] });
      if (!location?.warehouse) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Lot tidak ditemukan');
      assertBranchAccess(location.warehouse.branchId, branchIds);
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

    async traceSerial(id, branchIds = null) {
      const serial = await models.InventorySerial.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
      if (!serial) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Serial tidak ditemukan');
      const location = await models.InventoryLocation.findByPk(serial.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] });
      if (!location?.warehouse) throw new AppError(404, 'RECALL_TARGET_NOT_FOUND', 'Serial tidak ditemukan');
      assertBranchAccess(location.warehouse.branchId, branchIds);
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

    async eligibleFulfillmentSales({ page = 1, limit = 20 } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      const branchFilter = scopedBranchIds !== null ? 'AND w.branch_id = ANY(CAST($branchIds AS uuid[]))' : '';
      const [ids, countRows] = await Promise.all([
        db.query(
          `SELECT s.id
           FROM sales s
           JOIN inventory_warehouses w ON w.id = s.warehouse_id
           WHERE s.status = 'done'
             ${branchFilter}
             AND NOT EXISTS (
               SELECT 1 FROM fulfillment_orders f WHERE f.sale_id = s.id
             )
           ORDER BY s.created_at DESC
           LIMIT $limit OFFSET $offset`,
          { bind: { limit, offset: (page - 1) * limit, ...(scopedBranchIds !== null ? { branchIds: scopedBranchIds } : {}) }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT COUNT(*)::integer AS total
           FROM sales s
           JOIN inventory_warehouses w ON w.id = s.warehouse_id
           WHERE s.status = 'done'
             ${branchFilter}
             AND NOT EXISTS (
               SELECT 1 FROM fulfillment_orders f WHERE f.sale_id = s.id
             )`,
          { bind: scopedBranchIds !== null ? { branchIds: scopedBranchIds } : {}, type: QueryTypes.SELECT }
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

    async listFulfillmentOrders({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      const scopedWarehouseIds = await warehouseIdsForBranches(branchIds);
      const result = await models.FulfillmentOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: fulfillmentIncludes.map((include) => include.as === 'sale' && Array.isArray(branchIds)
          ? { ...include, required: true, where: { warehouseId: { [Op.in]: scopedWarehouseIds } } }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      const rows = result.rows.map(asPlain);
      const saleIds = rows.filter((order) => ['pending', 'picking'].includes(order.status)).map((order) => order.saleId);
      const pickingRows = saleIds.length ? await db.query(
        `SELECT e.reference AS "saleId", m.product_id AS "productId",
                l.code AS "locationCode", l.name AS "locationName",
                ABS(SUM(m.quantity_delta))::numeric(14,3)::text AS quantity
         FROM inventory_events e
         JOIN inventory_movements m ON m.event_id = e.id
         JOIN inventory_locations l ON l.id = m.location_id
         WHERE e.event_type = 'sale' AND e.reference IN (:saleIds)
           AND m.item_type = 'product' AND m.product_id IS NOT NULL AND m.quantity_delta < 0
         GROUP BY e.reference, m.product_id, l.code, l.name
         ORDER BY l.code, l.name, m.product_id`,
        { replacements: { saleIds }, type: QueryTypes.SELECT }
      ) : [];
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
      return db.transaction(async (transaction) => {
        const sale = await models.Sale.findByPk(input.saleId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!sale || sale.status !== 'done') {
          throw new AppError(404, 'FULFILLMENT_SALE_NOT_FOUND', 'Transaksi selesai tidak ditemukan');
        }
        await assertSaleBranchAccess(sale.id, branchIds, transaction);
        let pickupSlot = null;
        if (input.fulfillmentType === 'pickup') {
          const [slot] = await db.query(
            `SELECT id, warehouse_id AS "warehouseId", capacity
             FROM fulfillment_pickup_slots
             WHERE id = :slotId AND active = true
             FOR UPDATE`,
            { replacements: { slotId: input.pickupSlotId }, type: QueryTypes.SELECT, transaction }
          );
          if (!slot) throw new AppError(404, 'PICKUP_SLOT_NOT_FOUND', 'Slot pickup aktif tidak ditemukan');
          const [saleWarehouse] = await db.query(
            'SELECT warehouse_id AS "warehouseId" FROM sales WHERE id = :saleId',
            { replacements: { saleId: sale.id }, type: QueryTypes.SELECT, transaction }
          );
          if (saleWarehouse?.warehouseId !== slot.warehouseId) {
            throw new AppError(409, 'PICKUP_SLOT_WAREHOUSE_MISMATCH', 'Slot pickup harus berasal dari gudang transaksi');
          }
          const [booking] = await db.query(
            `SELECT COUNT(*)::integer AS total FROM fulfillment_orders
             WHERE pickup_slot_id = :slotId AND status <> 'cancelled'`,
            { replacements: { slotId: slot.id }, type: QueryTypes.SELECT, transaction }
          );
          if (Number(booking.total) >= Number(slot.capacity)) {
            throw new AppError(409, 'PICKUP_SLOT_FULL', 'Kapasitas slot pickup sudah penuh');
          }
          pickupSlot = slot;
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
          pickupSlotId: pickupSlot?.id ?? null,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
        return asPlain(await models.FulfillmentOrder.findByPk(order.id, {
          include: fulfillmentIncludes,
          transaction
        }));
      });
    },

    async transitionFulfillmentOrder(id, input, branchIds = null) {
      return db.transaction(async (transaction) => {
        const order = await models.FulfillmentOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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
          const shipments = await models.FulfillmentShipment.findAll({
            where: { fulfillmentOrderId: id, status: { [Op.ne]: 'cancelled' } },
            transaction
          });
          if (shipments.length) {
            throw new AppError(409, 'SHIPMENTS_MUST_BE_DELIVERED', 'Tandai setiap paket terkirim sebagai diterima sebelum menyelesaikan fulfillment');
          }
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
    },

    async createFulfillmentShipment(orderId, input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const order = await models.FulfillmentOrder.findByPk(orderId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        await assertSaleBranchAccess(order.saleId, branchIds, transaction);
        if (order.fulfillmentType !== 'delivery' || !['packed', 'partially_shipped'].includes(order.status)) {
          throw new AppError(409, 'FULFILLMENT_NOT_SHIPPABLE', 'Hanya pesanan delivery yang sudah packed atau terkirim sebagian dapat dikirim');
        }
        if (!input.items?.length) throw new AppError(400, 'EMPTY_FULFILLMENT_SHIPMENT', 'Paket harus memuat minimal satu barang');
        const saleItems = await models.SaleItem.findAll({
          where: { saleId: order.saleId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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

        const shipment = await models.FulfillmentShipment.create({
          id: idGenerator(),
          fulfillmentOrderId: order.id,
          carrier: input.carrier.trim(),
          trackingNumber: input.trackingNumber.trim(),
          status: 'shipped',
          shippedAt: new Date(),
          createdBy: actorId
        }, { transaction });
        await models.FulfillmentShipmentLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          shipmentId: shipment.id,
          saleItemId: line.saleItemId,
          quantity: Number(line.quantity).toFixed(3)
        })), { transaction });

        for (const line of input.items) {
          shippedTotals.set(line.saleItemId, (shippedTotals.get(line.saleItemId) ?? 0) + Number(line.quantity));
        }
        const fullyShipped = saleItems.every((item) =>
          (shippedTotals.get(item.id) ?? 0) >= Number(item.quantity) - 0.000001
        );
        const shippedAt = new Date();
        await order.update({
          status: fullyShipped ? 'shipped' : 'partially_shipped',
          shippedAt,
          ...(fullyShipped ? {
            carrier: shipment.carrier,
            trackingNumber: shipment.trackingNumber
          } : {})
        }, { transaction });
        return asPlain(await models.FulfillmentOrder.findByPk(order.id, {
          include: fulfillmentIncludes,
          transaction
        }));
      });
    },

    async deliverFulfillmentShipment(shipmentId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const shipment = await models.FulfillmentShipment.findByPk(shipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!shipment) throw new AppError(404, 'FULFILLMENT_SHIPMENT_NOT_FOUND', 'Paket pengiriman tidak ditemukan');
        if (shipment.status !== 'shipped') {
          throw new AppError(409, 'FULFILLMENT_SHIPMENT_INVALID_STATE', 'Hanya paket yang dikirim dapat ditandai diterima');
        }
        const order = await models.FulfillmentOrder.findByPk(shipment.fulfillmentOrderId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!order) throw new AppError(404, 'FULFILLMENT_NOT_FOUND', 'Pesanan fulfillment tidak ditemukan');
        await assertSaleBranchAccess(order.saleId, branchIds, transaction);
        const deliveredAt = new Date();
        await shipment.update({ status: 'delivered', deliveredAt }, { transaction });
        const shipments = await models.FulfillmentShipment.findAll({
          where: { fulfillmentOrderId: order.id, status: { [Op.ne]: 'cancelled' } },
          transaction
        });
        const saleItems = await models.SaleItem.findAll({
          where: { saleId: order.saleId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const shippedTotals = await shippedQuantityBySaleItem(order.id, transaction);
        const fullyShipped = saleItems.every((item) =>
          (shippedTotals.get(item.id) ?? 0) >= Number(item.quantity) - 0.000001
        );
        if (fullyShipped && shipments.length && shipments.every((item) =>
          item.id === shipment.id || item.status === 'delivered'
        )) {
          await order.update({ status: 'delivered', deliveredAt }, { transaction });
        }
        return asPlain(shipment);
      });
    }
  };
}

export const inventoryWorkflowService = createInventoryWorkflowService();
