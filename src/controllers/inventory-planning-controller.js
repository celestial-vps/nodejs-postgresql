import { inventoryPlanningService } from '../services/inventory-planning-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const getInventoryForecast = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.forecast(request.validatedQuery)));
});

export const listInventoryReservations = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listReservations(request.validatedQuery)));
});

export const createInventoryReservation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createReservation(
    request.body,
    request.user.id
  )));
});

export const allocateInventoryReservation = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.allocateReservation(request.params.id)));
});

export const releaseInventoryReservation = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.releaseReservation(request.params.id)));
});

export const listInventoryBins = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listBins(request.validatedQuery)));
});

export const createInventoryBin = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createBin(request.body)));
});

export const getInventoryCapacityReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.capacityReport(request.validatedQuery)));
});

export const updateWarehouseCapacity = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.updateWarehouseCapacity(
    request.params.id, request.body
  )));
});

export const updateBinCapacity = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.updateBinCapacity(
    request.params.id, request.body
  )));
});

export const getBranchReplenishmentRecommendations = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.branchReplenishmentRecommendations(
    request.validatedQuery
  )));
});

export const listPutawayTasks = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.listPutawayTasks(request.validatedQuery)));
});

export const createPutawayTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryPlanningService.createPutawayTask(
    request.body,
    request.user.id
  )));
});

export const completePutawayTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.completePutawayTask(
    request.params.id,
    request.user.id
  )));
});

export const getSupplierScorecards = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.supplierScorecards(request.validatedQuery)));
});

export const getInventoryAuditReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryPlanningService.auditReport(request.validatedQuery)));
});
