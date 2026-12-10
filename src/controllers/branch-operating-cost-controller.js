import { branchOperatingCostService } from '../services/branch-operating-cost-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const createBranchOperatingCost = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await branchOperatingCostService.create(request.body, request.user.id, request.branchIds)
  ));
});

export const listBranchOperatingCosts = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await branchOperatingCostService.list(request.validatedQuery, request.branchIds)
  ));
});

export const getBranchOperatingCostTrends = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await branchOperatingCostService.trends(request.validatedQuery, request.branchIds)
  ));
});
