import { sustainabilityEmissionsService } from '../services/sustainability-emissions-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listEmissionActivities = asyncHandler(async (request, response) => {
  response.json(successResponse(await sustainabilityEmissionsService.list(request.validatedQuery)));
});

export const createEmissionActivity = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await sustainabilityEmissionsService.create(request.body, request.user.id)));
});
