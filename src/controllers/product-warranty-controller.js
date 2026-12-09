import {
  createWarrantyClaim,
  listMyWarrantyClaims,
  listWarrantyClaims,
  updateWarrantyClaimStatus
} from '../services/product-warranty-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const createMine = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await createWarrantyClaim(
    request.user.id,
    request.body,
    request.validatedHeaders.idempotencyKey
  )));
});

export const listMine = asyncHandler(async (request, response) => {
  response.json(successResponse(await listMyWarrantyClaims(request.user.id, request.validatedQuery)));
});

export const listAll = asyncHandler(async (request, response) => {
  response.json(successResponse(await listWarrantyClaims(request.validatedQuery)));
});

export const updateStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await updateWarrantyClaimStatus(
    request.params.claimId,
    request.body,
    request.user.id
  )));
});
