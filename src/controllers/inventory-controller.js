import { inventoryService } from '../services/inventory-service.js';
import { inventoryApprovalService } from '../services/inventory-approval-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listWarehouses = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listWarehouses(request.branchIds)));
});

export const listPosWarehouses = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listPosWarehouses(request.user)));
});

export const createWarehouse = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createWarehouse(request.body, request.branchIds)));
});

export const setDefaultWarehouse = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.setDefaultWarehouse(request.params.id, request.branchIds)));
});

export const createLocation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createLocation(request.params.id, request.body, request.branchIds)));
});

export const listBalances = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listBalances(request.validatedQuery, request.branchIds)));
});

export const listReorderAlerts = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listReorderAlerts(request.validatedQuery, request.branchIds)));
});

export const getReorderSetting = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.getReorderSetting(request.validatedQuery, request.branchIds)));
});

export const saveReorderSetting = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.saveReorderSetting(request.body, request.branchIds)));
});

export const listMovements = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listMovements(request.validatedQuery, request.branchIds)));
});

export const listExpiringLots = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listExpiringLots(request.validatedQuery, request.branchIds)));
});

export const receiveInventory = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.receive(request.body, request.user.id, undefined, request.branchIds)));
});

export const adjustInventory = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await inventoryApprovalService.createRequest(
    'adjustment', request.body, request.user.id, request.branchIds
  )));
});

export const transferInventory = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.transfer(request.body, request.user.id, undefined, request.branchIds)));
});

export const updateTracking = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.updateTracking(
    request.params.itemType, request.params.id, request.body.trackingMode, request.branchIds
  )));
});

export const listSerials = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listSerials(
    request.params.itemType, request.params.id, request.validatedQuery.locationId, request.branchIds
  )));
});

export const createStocktake = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createStocktake(request.body, request.user.id, request.branchIds)));
});

export const listStocktakes = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listStocktakes(request.validatedQuery, request.branchIds)));
});

export const postStocktake = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await inventoryApprovalService.createRequest(
    'stocktake', { stocktakeId: request.params.id }, request.user.id, request.branchIds
  )));
});

export const listInventoryApprovals = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryApprovalService.list({
    ...request.validatedQuery,
    branchIds: request.branchIds
  })));
});

export const inventoryHistoryReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.reportInventory(request.validatedQuery, request.branchIds)));
});

export const inventoryOperationsMetrics = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.getOperationsMetrics(request.branchIds)));
});

export const approveInventoryRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryApprovalService.approve(
    request.params.id, request.user.id, request.body.decisionNote ?? null, request.branchIds
  )));
});

export const rejectInventoryRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryApprovalService.reject(
    request.params.id, request.user.id, request.body.decisionNote, request.branchIds
  )));
});
