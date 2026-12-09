import { storeOperationsService } from '../services/store-operations-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listWarehouses = asyncHandler(async (_request, response) => {
  response.json(successResponse(await storeOperationsService.listWarehouses()));
});

export const listTasks = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listTasks(request.validatedQuery));
});

export const createTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createTask(request.body, request.user.id)));
});

export const updateTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.updateTask(request.params.id, request.body)));
});

export const listIncidents = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listIncidents(request.validatedQuery));
});

export const createIncident = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createIncident(request.body, request.user.id)));
});

export const resolveIncident = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.resolveIncident(
    request.params.id,
    request.body.resolutionNote
  )));
});

export const listMaintenance = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listMaintenance(request.validatedQuery));
});

export const createMaintenance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createMaintenance(request.body, request.user.id)));
});

export const listWaste = asyncHandler(async (request, response) => {
  response.json(await storeOperationsService.listWaste(request.validatedQuery));
});

export const createWaste = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.createWaste(request.body, request.user.id)));
});

export const getChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.getChecklist(request.validatedQuery)));
});

export const saveChecklist = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeOperationsService.saveChecklist(request.body, request.user.id)));
});

export const completeChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeOperationsService.completeChecklist(request.params.id, request.user.id)));
});
