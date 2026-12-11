import { inventoryPlanningService } from '../services/inventory-planning-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const getInventoryForecast = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.forecast(request.validatedQuery, request.branchIds)));
});

export const createDraftPurchaseOrdersFromForecast = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createDraftPurchaseOrdersFromForecast(
    request.body,
    request.user.id,
    request.branchIds
  )));
});

export const listInventoryReservations = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listReservations(request.validatedQuery, request.branchIds)));
});

export const createInventoryReservation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createReservation(
    request.body,
    request.user.id,
    request.branchIds
  )));
});

export const allocateInventoryReservation = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.allocateReservation(request.params.id, request.branchIds)));
});

export const releaseInventoryReservation = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.releaseReservation(request.params.id, request.branchIds)));
});

export const listInventoryBins = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listBins(request.validatedQuery, request.branchIds)));
});

export const createInventoryBin = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createBin(request.body, request.branchIds)));
});

export const getInventoryCapacityReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.capacityReport(request.validatedQuery, request.branchIds)));
});

export const updateWarehouseCapacity = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.updateWarehouseCapacity(
    request.params.id, request.body, request.branchIds
  )));
});

export const updateBinCapacity = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.updateBinCapacity(
    request.params.id, request.body, request.branchIds
  )));
});

export const getBranchReplenishmentRecommendations = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.branchReplenishmentRecommendations(
    request.validatedQuery, request.branchIds
  )));
});

export const listPutawayTasks = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listPutawayTasks(request.validatedQuery, request.branchIds)));
});

export const createPutawayTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createPutawayTask(
    request.body,
    request.user.id,
    request.branchIds
  )));
});

export const completePutawayTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.completePutawayTask(
    request.params.id,
    request.user.id,
    request.branchIds
  )));
});

export const getSupplierScorecards = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.supplierScorecards(request.validatedQuery, request.branchIds)));
});

export const getInventoryAuditReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.auditReport(request.validatedQuery, request.branchIds)));
});

export const getInventoryStockAgeingReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.stockAgeing(request.validatedQuery, request.branchIds)));
});
