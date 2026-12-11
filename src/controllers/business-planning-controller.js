import { businessPlanningService } from '../services/business-planning-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listBusinessScenarios = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessPlanningService.list({ branchIds: request.branchIds })));
});

export const createBusinessScenario = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await businessPlanningService.create(request.body, {
    actorId: request.user.id,
    branchIds: request.branchIds
  })));
});

export const compareBusinessScenarioActuals = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessPlanningService.compareActuals(request.params.id, request.branchIds)));
});

export const reviewBusinessScenario = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessPlanningService.review(request.params.id, request.body, request.user.id, request.branchIds)));
});

export const updateBusinessOpeningProgress = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessPlanningService.updateOpeningProgress(request.params.id, request.body, request.branchIds)));
});
