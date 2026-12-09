import { inventoryService } from '../services/inventory-service.js';
import { inventoryApprovalService } from '../services/inventory-approval-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listWarehouses = asyncHandler(async (_request, response) => {
  response.json(successResponse(await inventoryService.listWarehouses()));
});

export const listPosWarehouses = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listPosWarehouses(request.user)));
});

export const createWarehouse = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createWarehouse(request.body)));
});

export const setDefaultWarehouse = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.setDefaultWarehouse(request.params.id)));
});

export const createLocation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createLocation(request.params.id, request.body)));
});

export const listBalances = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listBalances(request.validatedQuery)));
});

export const listReorderAlerts = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listReorderAlerts(request.validatedQuery)));
});

export const getReorderSetting = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.getReorderSetting(request.validatedQuery)));
});

export const saveReorderSetting = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.saveReorderSetting(request.body)));
});

export const listMovements = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listMovements(request.validatedQuery)));
});

export const listExpiringLots = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listExpiringLots(request.validatedQuery)));
});

export const receiveInventory = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.receive(request.body, request.user.id)));
});

export const adjustInventory = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await inventoryApprovalService.createRequest(
    'adjustment', request.body, request.user.id
  )));
});

export const transferInventory = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.transfer(request.body, request.user.id)));
});

export const updateTracking = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.updateTracking(
    request.params.itemType, request.params.id, request.body.trackingMode
  )));
});

export const listSerials = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listSerials(
    request.params.itemType, request.params.id, request.validatedQuery.locationId
  )));
});

export const createStocktake = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryService.createStocktake(request.body, request.user.id)));
});

export const listStocktakes = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.listStocktakes(request.validatedQuery)));
});

export const postStocktake = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await inventoryApprovalService.createRequest(
    'stocktake', { stocktakeId: request.params.id }, request.user.id
  )));
});

export const listInventoryApprovals = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryApprovalService.list({
    ...request.validatedQuery,
    branchIds: request.branchIds
  })));
});

export const inventoryHistoryReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryService.reportInventory(request.validatedQuery)));
});

export const inventoryOperationsMetrics = asyncHandler(async (_request, response) => {
  response.json(successResponse(await inventoryService.getOperationsMetrics()));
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
