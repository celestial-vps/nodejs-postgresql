import { publicCareerService } from '../services/public-career-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listPublicCareerOpenings = asyncHandler(async (_request, response) => {
  response.json(successResponse(await publicCareerService.listOpenings()));
});

export const applyToPublicCareer = asyncHandler(async (request, response) => {
  if (request.body.website) {
    response.status(202).json(successResponse({ accepted: true }));
    return;
  }
  const result = await publicCareerService.apply(request.body);
  response.status(201).json(successResponse(result));
});

export const trackPublicCareerApplication = asyncHandler(async (request, response) => {
  response.json(successResponse(await publicCareerService.track(request.params.token)));
});
