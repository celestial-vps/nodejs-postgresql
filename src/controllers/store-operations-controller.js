import { storeOperationsService } from '../services/store-operations-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listWarehouses = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.listWarehouses(request.branchIds)));
});

export const listTasks = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listTasks(request.validatedQuery, request.branchIds));
});

export const createTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createTask(request.body, request.user.id, request.branchIds)));
});

export const updateTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.updateTask(request.params.id, request.body, request.branchIds)));
});

export const listIncidents = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listIncidents(request.validatedQuery, request.branchIds));
});

export const createIncident = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createIncident(request.body, request.user.id, request.branchIds)));
});

export const resolveIncident = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.resolveIncident(
    request.params.id,
    request.body.resolutionNote
    , request.branchIds
  )));
});

export const listMaintenance = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listMaintenance(request.validatedQuery, request.branchIds));
});

export const createMaintenance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createMaintenance(request.body, request.user.id, request.branchIds)));
});

export const listWaste = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listWaste(request.validatedQuery, request.branchIds));
});

export const createWaste = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createWaste(request.body, request.user.id, request.branchIds)));
});

export const listTemperatureLogs = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listTemperatureLogs(request.validatedQuery, request.branchIds));
});

export const createTemperatureLog = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createTemperatureLog(request.body, request.user.id, request.branchIds)));
});

export const listCleanlinessLogs = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listCleanlinessLogs(request.validatedQuery, request.branchIds));
});

export const createCleanlinessLog = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createCleanlinessLog(request.body, request.user.id, request.branchIds)));
});

export const listAssetHandovers = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listAssetHandovers(request.validatedQuery, request.branchIds));
});

export const createAssetHandover = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createAssetHandover(request.body, request.user.id, request.branchIds)));
});

export const returnAssetHandover = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.returnAssetHandover(
    request.params.id, request.body, request.user.id, request.branchIds
  )));
});

export const getChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.getChecklist(request.validatedQuery, request.branchIds)));
});

export const saveChecklist = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.saveChecklist(request.body, request.user.id, request.branchIds)));
});

export const completeChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.completeChecklist(request.params.id, request.user.id, request.branchIds)));
});
