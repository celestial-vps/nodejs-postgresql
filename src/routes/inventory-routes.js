import { Router } from 'express';
import {
  adjustInventory,
  approveInventoryRequest,
  createLocation,
  createStocktake,
  createWarehouse,
  getReorderSetting,
  inventoryHistoryReport,
  inventoryOperationsMetrics,
  listBalances,
  listInventoryApprovals,
  listExpiringLots,
  listMovements,
  listPosWarehouses,
  listReorderAlerts,
  listSerials,
  listStocktakes,
  listWarehouses,
  postStocktake,
  receiveInventory,
  rejectInventoryRequest,
  saveReorderSetting,
  setDefaultWarehouse,
  transferInventory,
  updateTracking
} from '../controllers/inventory-controller.js';
import {
  cancelPurchaseOrder,
  createCycleCountSchedule,
  createFulfillmentOrder,
  createPurchaseOrder,
  createSupplierReturn,
  createFulfillmentShipment,
  deliverFulfillmentShipment,
  getPurchasePriceVariance,
  generateCycleCountTask,
  listCycleCountSchedules,
  listCycleCountTasks,
  listEligibleFulfillmentSales,
  listFulfillmentOrders,
  listQualityInspections,
  listPurchaseOrders,
  listRecallTargets,
  listSupplierReturns,
  orderPurchaseOrder,
  receivePurchaseOrder,
  decideQualityInspectionLine,
  setCycleCountScheduleActive,
  setRecallHold,
  startCycleCountTask,
  traceRecallLot,
  traceRecallSerial,
  transitionFulfillmentOrder,
  transitionSupplierReturn
} from '../controllers/inventory-workflow-controller.js';
import {
  allocateInventoryReservation,
  completePutawayTask,
  createInventoryBin,
  createInventoryReservation,
  createDraftPurchaseOrdersFromForecast,
  createPutawayTask,
  getBranchReplenishmentRecommendations,
  getInventoryCapacityReport,
  getInventoryAuditReport,
  getInventoryStockAgeingReport,
  getInventoryForecast,
  getSupplierScorecards,
  listInventoryBins,
  listInventoryReservations,
  listPutawayTasks,
  releaseInventoryReservation,
  updateBinCapacity,
  updateWarehouseCapacity
} from '../controllers/inventory-planning-controller.js';
import { attachBranchScope, authenticate, authorize, authorizeBranchAction, authorizeInventoryApprovalBranchAction, authorizePermission, authorizeWarehouseBranchAction, requireUnscopedAccess } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';
import { assertUserCanAccessWarehouse } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import {
  approveInventoryTransferOrder,
  createInventoryTransferOrder,
  createPosReservation,
  dispatchInventoryTransferOrder,
  listInventoryTransferOrders,
  listMyPosReservations,
  lookupInventoryScanCode,
  receiveInventoryTransferOrder,
  rejectInventoryTransferOrder
} from '../controllers/inventory-advanced-controller.js';

const router = Router();

router.get('/pos/warehouses', authenticate, listPosWarehouses);
router.get('/pos/scan/lookup', authenticate, validateQuery(schemas.inventoryScanLookup), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.validatedQuery.warehouseId);
  next();
}), lookupInventoryScanCode);
router.get('/pos/reservations', authenticate, validateQuery(schemas.inventoryPosReservationList), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.validatedQuery.warehouseId);
  next();
}), authorizeWarehouseBranchAction('view'), listMyPosReservations);
router.post('/pos/reservations', authenticate, validate(schemas.inventoryPosReservationCreate), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.body.warehouseId);
  next();
}), authorizeWarehouseBranchAction('change'), createPosReservation);
router.get('/approvals', authenticate, authorizePermission('inventory.approvals.view'), attachBranchScope, validateQuery(schemas.inventoryApprovalList), authorizeBranchAction('view'), listInventoryApprovals);
router.post('/approvals/:id/approve', authenticate, authorizePermission('inventory.approvals.decide'), attachBranchScope, validateUuidParam, authorizeInventoryApprovalBranchAction('approve'), validate(schemas.inventoryApprovalDecision), approveInventoryRequest);
router.post('/approvals/:id/reject', authenticate, authorizePermission('inventory.approvals.decide'), attachBranchScope, validateUuidParam, authorizeInventoryApprovalBranchAction('approve'), validate(schemas.inventoryApprovalRejection), rejectInventoryRequest);
router.use(authenticate, authorize('admin'), attachBranchScope);
router.get('/warehouses', listWarehouses);
router.post('/warehouses', validate(schemas.inventoryWarehouseCreate), createWarehouse);
router.put('/warehouses/:id/default', validateUuidParam, setDefaultWarehouse);
router.post('/warehouses/:id/locations', validateUuidParam, validate(schemas.inventoryLocationCreate), createLocation);
router.get('/balances', validateQuery(schemas.inventoryList), listBalances);
router.get('/reorder-alerts', validateQuery(schemas.inventoryList), listReorderAlerts);
router.get('/reports/history', validateQuery(schemas.inventoryReportQuery), inventoryHistoryReport);
router.get('/operations-metrics', inventoryOperationsMetrics);
router.get('/planning/forecast', validateQuery(schemas.inventoryForecastQuery), getInventoryForecast);
router.get('/planning/capacity', validateQuery(schemas.inventoryCapacityQuery), getInventoryCapacityReport);
router.get('/planning/replenishment', validateQuery(schemas.inventoryReplenishmentQuery), getBranchReplenishmentRecommendations);
router.put('/warehouses/:id/capacity', validateUuidParam, validate(schemas.inventoryCapacityUpdate), updateWarehouseCapacity);
router.put('/bins/:id/capacity', validateUuidParam, validate(schemas.inventoryCapacityUpdate), updateBinCapacity);
router.get('/supplier-scorecards', validateQuery(schemas.inventorySupplierScorecardQuery), getSupplierScorecards);
router.get('/reports/audit', validateQuery(schemas.inventoryAuditQuery), getInventoryAuditReport);
router.get('/reports/stock-ageing', validateQuery(schemas.inventoryStockAgeingQuery), getInventoryStockAgeingReport);
router.get('/reservations', validateQuery(schemas.inventoryReservationList), listInventoryReservations);
router.post('/reservations', validate(schemas.inventoryReservationCreate), createInventoryReservation);
router.post('/reservations/:id/allocate', validateUuidParam, allocateInventoryReservation);
router.post('/reservations/:id/release', validateUuidParam, releaseInventoryReservation);
router.get('/bins', validateQuery(schemas.inventoryBinList), listInventoryBins);
router.post('/bins', validate(schemas.inventoryBinCreate), createInventoryBin);
router.get('/putaway/tasks', validateQuery(schemas.inventoryPutawayList), listPutawayTasks);
router.post('/putaway/tasks', validate(schemas.inventoryPutawayCreate), createPutawayTask);
router.post('/putaway/tasks/:id/complete', validateUuidParam, completePutawayTask);
router.get('/transfer-orders', validateQuery(schemas.inventoryTransferOrderList), listInventoryTransferOrders);
router.post('/transfer-orders', validate(schemas.inventoryTransferOrderCreate), createInventoryTransferOrder);
router.post('/transfer-orders/:id/approve', validateUuidParam, validate(schemas.inventoryTransferOrderDecision), approveInventoryTransferOrder);
router.post('/transfer-orders/:id/reject', validateUuidParam, validate(schemas.inventoryTransferOrderRejection), rejectInventoryTransferOrder);
router.post('/transfer-orders/:id/dispatch', validateUuidParam, dispatchInventoryTransferOrder);
router.post('/transfer-orders/:id/receive', validateUuidParam, receiveInventoryTransferOrder);
router.get('/reorder-settings', validateQuery(schemas.inventoryReorderSettingQuery), getReorderSetting);
router.put('/reorder-settings', validate(schemas.inventoryReorderSetting), saveReorderSetting);
router.get('/movements', validateQuery(schemas.inventoryList), listMovements);
router.get('/expiring-lots', validateQuery(schemas.inventoryList), listExpiringLots);
router.post('/receipts', validate(schemas.inventoryReceipt), receiveInventory);
router.post('/adjustments', validate(schemas.inventoryAdjustment), adjustInventory);
router.post('/transfers', validate(schemas.inventoryTransfer), transferInventory);
router.patch('/items/:itemType/:id/tracking', requireUnscopedAccess, validate(schemas.inventoryItemParams, 'params'), validate(schemas.inventoryTrackingUpdate), updateTracking);
router.get('/items/:itemType/:id/serials', validate(schemas.inventoryItemParams, 'params'), validateQuery(schemas.inventoryList), listSerials);
router.get('/stocktakes', validateQuery(schemas.inventoryList), listStocktakes);
router.post('/stocktakes', validate(schemas.inventoryStocktakeCreate), createStocktake);
router.post('/stocktakes/:id/post', validateUuidParam, postStocktake);

router.get('/purchase-orders/price-variance', validateQuery(schemas.inventoryPurchasePriceVarianceQuery), getPurchasePriceVariance);
router.post('/purchase-orders/from-reorder-plan', validate(schemas.inventoryReorderPlan), createDraftPurchaseOrdersFromForecast);
router.get('/purchase-orders', validateQuery(schemas.inventoryWorkflowList), listPurchaseOrders);
router.post('/purchase-orders', validate(schemas.inventoryPurchaseOrderCreate), createPurchaseOrder);
router.post('/purchase-orders/:id/order', validateUuidParam, orderPurchaseOrder);
router.post('/purchase-orders/:id/cancel', validateUuidParam, cancelPurchaseOrder);
router.post('/purchase-orders/:id/receive', validateUuidParam, validate(schemas.inventoryPurchaseOrderReceive), receivePurchaseOrder);
router.get('/quality/inspections', validateQuery(schemas.inventoryQualityInspectionList), listQualityInspections);
router.post('/quality/inspection-lines/:id/decision', validateUuidParam, validate(schemas.inventoryQualityDecision), decideQualityInspectionLine);

router.get('/supplier-returns', validateQuery(schemas.inventoryWorkflowList), listSupplierReturns);
router.post('/supplier-returns', validate(schemas.inventorySupplierReturnCreate), createSupplierReturn);
router.patch('/supplier-returns/:id/status', validateUuidParam, validate(schemas.inventorySupplierReturnStatus), transitionSupplierReturn);

router.get('/cycle-count/schedules', validateQuery(schemas.inventoryWorkflowList), listCycleCountSchedules);
router.post('/cycle-count/schedules', validate(schemas.inventoryCycleCountScheduleCreate), createCycleCountSchedule);
router.patch('/cycle-count/schedules/:id', validateUuidParam, validate(schemas.inventoryCycleCountScheduleUpdate), setCycleCountScheduleActive);
router.post('/cycle-count/schedules/:id/generate', validateUuidParam, generateCycleCountTask);
router.get('/cycle-count/tasks', validateQuery(schemas.inventoryWorkflowList), listCycleCountTasks);
router.post('/cycle-count/tasks/:id/start', validateUuidParam, validate(schemas.inventoryCycleCountTaskStart), startCycleCountTask);

router.get('/recall/targets', validateQuery(schemas.inventoryRecallTargetQuery), listRecallTargets);
router.post('/recall/:targetType/:id/hold', validate(schemas.inventoryRecallTargetParams, 'params'), validate(schemas.inventoryRecallAction), setRecallHold('hold'));
router.post('/recall/:targetType/:id/release', validate(schemas.inventoryRecallTargetParams, 'params'), validate(schemas.inventoryRecallAction), setRecallHold('release'));
router.get('/recall/lots/:id/trace', validateUuidParam, traceRecallLot);
router.get('/recall/serials/:id/trace', validateUuidParam, traceRecallSerial);

router.get('/fulfillment/eligible-sales', validateQuery(schemas.inventoryWorkflowList), listEligibleFulfillmentSales);
router.get('/fulfillment/orders', validateQuery(schemas.inventoryWorkflowList), listFulfillmentOrders);
router.post('/fulfillment/orders', validate(schemas.inventoryFulfillmentCreate), createFulfillmentOrder);
router.post('/fulfillment/orders/:id/shipments', validateUuidParam, validate(schemas.inventoryFulfillmentShipmentCreate), createFulfillmentShipment);
router.post('/fulfillment/shipments/:id/deliver', validateUuidParam, deliverFulfillmentShipment);
router.patch('/fulfillment/orders/:id/status', validateUuidParam, validate(schemas.inventoryFulfillmentStatus), transitionFulfillmentOrder);

export default router;
