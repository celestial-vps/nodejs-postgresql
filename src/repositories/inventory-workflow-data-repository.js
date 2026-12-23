import { Op } from 'sequelize';
import { FulfillmentOrder, FulfillmentShipment, FulfillmentShipmentLine, InventoryCycleCountSchedule, InventoryCycleCountTask, InventoryEvent, InventoryLocation, InventoryLot, InventoryMovement, InventoryQualityInspection, InventoryQualityInspectionLine, InventoryRecallEvent, InventorySerial, InventoryStocktake, InventoryWarehouse, Customer, Product, PurchaseOrder, PurchaseOrderLine, PurchaseOrderReceipt, PurchaseOrderReceiptLine, RawMaterial, Sale, SaleItem, SupplierReturn, SupplierReturnLine, SupplierContract, SupplierContractLine, SupplierPortalResponse, Vendor } from '../config/models.js';
/**
 * Sequelize model code of inventory-workflow-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryWorkflowDataRepository {
  static workflowModels = {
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
  createInventoryWorkflowServiceCondition(models) {
    return [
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
  ];
  }
  createInventoryWorkflowServiceCondition2(models) {
    return [
      { model: models.SupplierPortalResponse, as: 'supplierResponse', required: false }
    ];
  }
  createInventoryWorkflowServiceCondition3(models) {
    return [
      { model: models.SupplierContract, as: 'supplierContract', attributes: ['id', 'contractNumber', 'paymentTermDays'] }
    ];
  }
  createInventoryWorkflowServiceCondition4(models) {
    return [{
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
  }
  shippedQuantityBySaleItemFulfillmentShipmentLineFindAll(models, orderId, transaction) {
    return models.FulfillmentShipmentLine.findAll({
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
  }
  warehouseIdsForBranchesInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  assertSaleBranchAccessSaleFindByPk(models, saleId, transaction) {
    return models.Sale.findByPk(saleId, {
      include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: ['id', 'branchId'], required: false }],
      transaction
    });
  }
  loadPurchaseOrderPurchaseOrderFindByPk(models, id, orderIncludes, transaction) {
    return models.PurchaseOrder.findByPk(id, {
      include: orderIncludes,
      transaction
    });
  }
  validateSupplierReturnItemsProductFindAll(models, productIds, transaction) {
    return models.Product.findAll({ where: { id: { [Op.in]: productIds }, active: true }, transaction });
  }
  validateSupplierReturnItemsRawMaterialFindAll(models, materialIds, transaction) {
    return models.RawMaterial.findAll({ where: { id: { [Op.in]: materialIds }, active: true }, transaction });
  }
  listPurchaseOrdersPurchaseOrderFindAndCountAll(models, status, orderIncludes, branchIds, limit, page) {
    return models.PurchaseOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: orderIncludes.map((include) => include.as === 'warehouse' && Array.isArray(branchIds)
          ? { ...include, where: { branchId: { [Op.in]: branchIds } }, required: true }
          : include),
        order: [['orderDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createPurchaseOrderVendorFindByPk(models, input, transaction) {
    return models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createPurchaseOrderInventoryWarehouseFindByPk(models, input, transaction) {
    return models.InventoryWarehouse.findByPk(input.warehouseId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createPurchaseOrderSupplierContractFindOne(models, vendor, orderDate, transaction) {
    return models.SupplierContract.findOne({
              where: {
                vendorId: vendor.id,
                status: 'active',
                startDate: { [Op.lte]: orderDate },
                endDate: { [Op.gte]: orderDate }
              },
              include: [{ model: models.SupplierContractLine, as: 'items' }],
              transaction
            });
  }
  createPurchaseOrderModelFindAll(Model, itemIds, transaction) {
    return Model.findAll({
            where: { id: { [Op.in]: itemIds }, active: true },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createPurchaseOrderPurchaseOrderCreate(models, idGenerator, vendor, warehouse, orderDate, input, contract, actorId, transaction) {
    return models.PurchaseOrder.create({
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
  }
  createPurchaseOrderPurchaseOrderLineBulkCreate(models, input, idGenerator, order, transaction) {
    return models.PurchaseOrderLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          purchaseOrderId: order.id,
          itemType: line.itemType,
          productId: line.itemType === 'product' ? line.itemId : null,
          rawMaterialId: line.itemType === 'raw-material' ? line.itemId : null,
          orderedQuantity: Number(line.orderedQuantity).toFixed(3),
          receivedQuantity: '0.000',
          unitCost: Number(line.unitCost).toFixed(2)
        })), { transaction });
  }
  orderPurchaseOrderPurchaseOrderFindByPk(models, id, transaction) {
    return models.PurchaseOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  cancelPurchaseOrderPurchaseOrderFindByPk2(models, id, transaction) {
    return models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.PurchaseOrder }
        });
  }
  receivePurchaseOrderPurchaseOrderReceiptFindByPk(models, idempotency, transaction) {
    return models.PurchaseOrderReceipt.findByPk(idempotency.entityId, { transaction });
  }
  receivePurchaseOrderInventoryQualityInspectionFindOne(models, receipt, transaction) {
    return models.InventoryQualityInspection.findOne({
            where: { purchaseOrderReceiptId: receipt.id },
            transaction
          });
  }
  receivePurchaseOrderPurchaseOrderFindByPk3(models, id, transaction) {
    return models.PurchaseOrder.findByPk(id, {
          include: [{ model: models.PurchaseOrderLine, as: 'items' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.PurchaseOrder }
        });
  }
  receivePurchaseOrderInventoryWarehouseFindByPk2(models, order, transaction) {
    return models.InventoryWarehouse.findByPk(order.warehouseId, { transaction });
  }
  receivePurchaseOrderInventoryWarehouseFindByPk3(models, order, transaction) {
    return models.InventoryWarehouse.findByPk(order.warehouseId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  receivePurchaseOrderInventoryLocationFindOne(models, warehouse, transaction) {
    return models.InventoryLocation.findOne({
          where: { warehouseId: warehouse.id, active: true, locationType: 'quarantine' },
          order: [['code', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  receivePurchaseOrderInventoryLocationCreate(models, idGenerator, warehouse, transaction) {
    return models.InventoryLocation.create({
            id: idGenerator(),
            warehouseId: warehouse.id,
            code: `QC-${warehouse.id.slice(0, 8).toUpperCase()}`,
            name: 'Karantina QC',
            locationType: 'quarantine'
          }, { transaction });
  }
  receivePurchaseOrderPurchaseOrderReceiptCreate(models, idGenerator, order, location, input, today, landedCostAmount, actorId, transaction) {
    return models.PurchaseOrderReceipt.create({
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
  }
  receivePurchaseOrderPurchaseOrderReceiptLineBulkCreate(models, receiptLines, receipt, transaction) {
    return models.PurchaseOrderReceiptLine.bulkCreate(receiptLines.map((line) => ({
          ...line,
          receiptId: receipt.id
        })), { transaction });
  }
  receivePurchaseOrderInventoryQualityInspectionCreate(models, idGenerator, receipt, warehouse, location, actorId, transaction) {
    return models.InventoryQualityInspection.create({
          id: idGenerator(),
          purchaseOrderReceiptId: receipt.id,
          warehouseId: warehouse.id,
          quarantineLocationId: location.id,
          status: 'pending',
          createdBy: actorId
        }, { transaction });
  }
  receivePurchaseOrderInventoryQualityInspectionLineBulkCreate(models, receiptLines, idGenerator, inspection, baseLines, transaction) {
    return models.InventoryQualityInspectionLine.bulkCreate(receiptLines.map((line, index) => ({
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
  }
  decideQualityInspectionLineInventoryQualityInspectionLineFindByPk(models, id, transaction) {
    return models.InventoryQualityInspectionLine.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: models.InventoryQualityInspectionLine }
        });
  }
  decideQualityInspectionLineInventoryQualityInspectionFindByPk(models, line, transaction) {
    return models.InventoryQualityInspection.findByPk(line.inspectionId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  decideQualityInspectionLineInventoryWarehouseFindByPk4(models, inspection, transaction) {
    return models.InventoryWarehouse.findByPk(inspection.warehouseId, { transaction });
  }
  decideQualityInspectionLineInventoryLocationFindOne2(models, inspection, transaction) {
    return models.InventoryLocation.findOne({
            where: { warehouseId: inspection.warehouseId, active: true, locationType: 'storage' },
            order: [['code', 'ASC']],
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  decideQualityInspectionLineInventoryQualityInspectionLineCount(models, inspection, transaction) {
    return models.InventoryQualityInspectionLine.count({
          where: { inspectionId: inspection.id, status: 'pending' },
          transaction
        });
  }
  decideQualityInspectionLineInventoryQualityInspectionFindByPk2(models, inspection, transaction) {
    return models.InventoryQualityInspection.findByPk(inspection.id, {
          include: [{
            model: models.InventoryQualityInspectionLine,
            as: 'items',
            include: [
              { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
              { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
            ]
          }],
          transaction
        });
  }
  listSupplierReturnsSupplierReturnFindAndCountAll(models, status, branchIds, limit, page) {
    return models.SupplierReturn.findAndCountAll({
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
  }
  createSupplierReturnVendorFindByPk2(models, input, transaction) {
    return models.Vendor.findByPk(input.vendorId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createSupplierReturnSupplierReturnCreate(models, idGenerator, branchId, vendor, input, actorId, transaction) {
    return models.SupplierReturn.create({
          id: idGenerator(),
          branchId,
          vendorId: vendor.id,
          status: 'draft',
          supplierReference: input.supplierReference ?? null,
          reason: input.reason,
          notes: input.notes ?? null,
          createdBy: actorId
        }, { transaction });
  }
  createSupplierReturnSupplierReturnLineBulkCreate(models, input, idGenerator, record, transaction) {
    return models.SupplierReturnLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          supplierReturnId: record.id,
          itemType: line.itemType,
          productId: line.itemType === 'product' ? line.itemId : null,
          rawMaterialId: line.itemType === 'raw-material' ? line.itemId : null,
          quantity: Number(line.quantity).toFixed(3),
          description: line.description ?? null
        })), { transaction });
  }
  createSupplierReturnSupplierReturnFindByPk(models, record, transaction) {
    return models.SupplierReturn.findByPk(record.id, {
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
        });
  }
  transitionSupplierReturnSupplierReturnFindByPk2(models, id, transaction) {
    return models.SupplierReturn.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  listCycleCountSchedulesInventoryCycleCountScheduleFindAndCountAll(models, branchIds, limit, page) {
    return models.InventoryCycleCountSchedule.findAndCountAll({
        include: [
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'code', 'name', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, include: [{ model: models.InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }] } : {}) },
          { model: models.InventoryCycleCountTask, as: 'tasks', where: { status: { [Op.in]: ['due', 'in_progress'] } }, required: false }
        ],
        order: [['nextDueDate', 'ASC'], ['name', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createCycleCountScheduleInventoryLocationFindByPk(models, input) {
    return models.InventoryLocation.findByPk(input.locationId, {
        include: [{ model: models.InventoryWarehouse, as: 'warehouse' }]
      });
  }
  createCycleCountScheduleInventoryCycleCountScheduleCreate(models, idGenerator, location, input, today, actorId) {
    return models.InventoryCycleCountSchedule.create({
        id: idGenerator(),
        locationId: location.id,
        name: input.name,
        frequencyDays: input.frequencyDays,
        nextDueDate: input.nextDueDate ?? today(),
        active: true,
        createdBy: actorId
      });
  }
  setCycleCountScheduleActiveInventoryCycleCountScheduleFindByPk(models, id) {
    return models.InventoryCycleCountSchedule.findByPk(id);
  }
  setCycleCountScheduleActiveInventoryLocationFindByPk(models, schedule) {
    return models.InventoryLocation.findByPk(schedule.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] });
  }
  generateCycleCountTaskInventoryCycleCountScheduleFindByPk(models, id, transaction) {
    return models.InventoryCycleCountSchedule.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  generateCycleCountTaskInventoryLocationFindByPk(models, schedule, transaction) {
    return models.InventoryLocation.findByPk(schedule.locationId, {
          include: [{ model: models.InventoryWarehouse, as: 'warehouse' }],
          transaction
        });
  }
  generateCycleCountTaskInventoryCycleCountTaskCreate(models, idGenerator, schedule, risk, transaction) {
    return models.InventoryCycleCountTask.create({
          id: idGenerator(),
          scheduleId: schedule.id,
          locationId: schedule.locationId,
          dueDate: schedule.nextDueDate,
          status: 'due',
          riskScore: risk.score,
          riskFactors: risk.factors
        }, { transaction });
  }
  listCycleCountTasksInventoryCycleCountTaskFindAndCountAll(models, status, branchIds, limit, page) {
    return models.InventoryCycleCountTask.findAndCountAll({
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
  }
  startCycleCountTaskInventoryCycleCountTaskFindByPk(models, id, transaction) {
    return models.InventoryCycleCountTask.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  startCycleCountTaskInventoryLocationFindByPk2(models, task, transaction) {
    return models.InventoryLocation.findByPk(task.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction });
  }
  setRecallHoldModelFindByPk(Model, id, transaction) {
    return Model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  setRecallHoldInventoryLocationFindByPk3(models, item, transaction) {
    return models.InventoryLocation.findByPk(item.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }], transaction });
  }
  setRecallHoldInventoryRecallEventCreate(models, idGenerator, targetType, item, action, reason, actorId, transaction) {
    return models.InventoryRecallEvent.create({
          id: idGenerator(),
          lotId: targetType === 'lot' ? item.id : null,
          serialId: targetType === 'serial' ? item.id : null,
          action,
          reason,
          actorId
        }, { transaction });
  }
  traceLotInventoryLotFindByPk(models, id) {
    return models.InventoryLot.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code', 'warehouseId'] },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
  }
  traceLotInventoryLocationFindByPk(models, lot) {
    return models.InventoryLocation.findByPk(lot.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] });
  }
  traceLotInventoryLotFindAll(models, lot) {
    return models.InventoryLot.findAll({
        where: {
          itemType: lot.itemType,
          productId: lot.productId,
          rawMaterialId: lot.rawMaterialId,
          lotNumber: lot.lotNumber
        },
        attributes: ['id']
      });
  }
  traceLotInventoryMovementFindAll(models, siblingLots) {
    return models.InventoryMovement.findAll({
        where: { lotId: { [Op.in]: siblingLots.map((row) => row.id) } },
        include: [
          { model: models.InventoryEvent, as: 'event' },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
          { model: models.InventorySerial, as: 'serial', attributes: ['serialNumber'], required: false }
        ],
        order: [['createdAt', 'ASC']]
      });
  }
  traceSerialInventorySerialFindByPk(models, id) {
    return models.InventorySerial.findByPk(id, {
        include: [
          { model: models.Product, as: 'product', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'], required: false },
          { model: models.InventoryRecallEvent, as: 'recallEvents', order: [['createdAt', 'DESC']] }
        ]
      });
  }
  traceSerialInventoryLocationFindByPk(models, serial) {
    return models.InventoryLocation.findByPk(serial.locationId, { include: [{ model: models.InventoryWarehouse, as: 'warehouse' }] });
  }
  traceSerialInventoryMovementFindAll(models, id) {
    return models.InventoryMovement.findAll({
        where: { serialId: id },
        include: [
          { model: models.InventoryEvent, as: 'event' },
          { model: models.InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] }
        ],
        order: [['createdAt', 'ASC']]
      });
  }
  eligibleFulfillmentSalesSaleFindAll(models, orderedIds) {
    return models.Sale.findAll({
        where: { id: { [Op.in]: orderedIds } },
        include: [{ model: models.SaleItem, as: 'items' }]
      });
  }
  listFulfillmentOrdersFulfillmentOrderFindAndCountAll(models, status, fulfillmentIncludes, branchIds, scopedWarehouseIds, limit, page) {
    return models.FulfillmentOrder.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include: fulfillmentIncludes.map((include) => include.as === 'sale' && Array.isArray(branchIds)
          ? { ...include, required: true, where: { warehouseId: { [Op.in]: scopedWarehouseIds } } }
          : include),
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createFulfillmentOrderSaleFindByPk(models, input, transaction) {
    return models.Sale.findByPk(input.saleId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createFulfillmentOrderFulfillmentOrderFindOne(models, sale, transaction) {
    return models.FulfillmentOrder.findOne({
          where: { saleId: sale.id },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createFulfillmentOrderFulfillmentOrderCreate(models, idGenerator, sale, input, pickupSlot, actorId, transaction) {
    return models.FulfillmentOrder.create({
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
  }
  createFulfillmentOrderFulfillmentOrderFindByPk(models, order, fulfillmentIncludes, transaction) {
    return models.FulfillmentOrder.findByPk(order.id, {
          include: fulfillmentIncludes,
          transaction
        });
  }
  transitionFulfillmentOrderFulfillmentOrderFindByPk2(models, id, transaction) {
    return models.FulfillmentOrder.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  transitionFulfillmentOrderFulfillmentShipmentFindAll(models, id, transaction) {
    return models.FulfillmentShipment.findAll({
            where: { fulfillmentOrderId: id, status: { [Op.ne]: 'cancelled' } },
            transaction
          });
  }
  createFulfillmentShipmentFulfillmentOrderFindByPk3(models, orderId, transaction) {
    return models.FulfillmentOrder.findByPk(orderId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createFulfillmentShipmentSaleItemFindAll(models, order, transaction) {
    return models.SaleItem.findAll({
          where: { saleId: order.saleId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createFulfillmentShipmentFulfillmentShipmentCreate(models, idGenerator, order, input, actorId, transaction) {
    return models.FulfillmentShipment.create({
          id: idGenerator(),
          fulfillmentOrderId: order.id,
          carrier: input.carrier.trim(),
          trackingNumber: input.trackingNumber.trim(),
          status: 'shipped',
          shippedAt: new Date(),
          createdBy: actorId
        }, { transaction });
  }
  createFulfillmentShipmentFulfillmentShipmentLineBulkCreate(models, input, idGenerator, shipment, transaction) {
    return models.FulfillmentShipmentLine.bulkCreate(input.items.map((line) => ({
          id: idGenerator(),
          shipmentId: shipment.id,
          saleItemId: line.saleItemId,
          quantity: Number(line.quantity).toFixed(3)
        })), { transaction });
  }
  createFulfillmentShipmentFulfillmentOrderFindByPk4(models, order, fulfillmentIncludes, transaction) {
    return models.FulfillmentOrder.findByPk(order.id, {
          include: fulfillmentIncludes,
          transaction
        });
  }
  deliverFulfillmentShipmentFulfillmentShipmentFindByPk(models, shipmentId, transaction) {
    return models.FulfillmentShipment.findByPk(shipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  deliverFulfillmentShipmentFulfillmentOrderFindByPk5(models, shipment, transaction) {
    return models.FulfillmentOrder.findByPk(shipment.fulfillmentOrderId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  deliverFulfillmentShipmentFulfillmentShipmentFindAll2(models, order, transaction) {
    return models.FulfillmentShipment.findAll({
          where: { fulfillmentOrderId: order.id, status: { [Op.ne]: 'cancelled' } },
          transaction
        });
  }
  deliverFulfillmentShipmentSaleItemFindAll2(models, order, transaction) {
    return models.SaleItem.findAll({
          where: { saleId: order.saleId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  /** Quality inspections, newest first, optionally limited to warehouses (warehouseIds null means all). */
  listQualityInspections(models, { status, warehouseIds, page, limit }) {
    return models.InventoryQualityInspection.findAndCountAll({
      where: { ...(status === 'all' ? {} : { status }), ...(warehouseIds ? { warehouseId: { [Op.in]: warehouseIds } } : {}) },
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
  }
}
