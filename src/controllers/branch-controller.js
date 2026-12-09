import { createBranch, listBranches, updateBranch } from '../services/branch-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const list = asyncHandler(async (_request, response) => {
  response.json(successResponse(await listBranches()));
});

export const create = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await createBranch(request.body)));
});

export const update = asyncHandler(async (request, response) => {
  response.json(successResponse(await updateBranch(request.params.id, request.body)));
});
