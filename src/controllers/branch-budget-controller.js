import { runOnReadReplica } from '../utils/read-replica.js';
import { branchBudgetService } from '../services/branch-budget-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const saveBranchBudget = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await branchBudgetService.save(request.body, request.user.id, request.branchIds)
  ));
});

export const listBranchBudgets = asyncHandler(async (request, response) => {
  response.json(successResponse(await branchBudgetService.list(request.validatedQuery, request.branchIds)));
});

export const reportBranchBudgets = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => branchBudgetService.report(request.validatedQuery, request.branchIds))));
});
