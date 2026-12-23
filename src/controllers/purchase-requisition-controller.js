import { purchaseRequisitionService } from '../services/purchase-requisition-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listPurchaseRequisitions = asyncHandler(async (_request, response) => {
  response.json(successResponse(await purchaseRequisitionService.list()));
});

export const createPurchaseRequisition = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await purchaseRequisitionService.create(
    request.body, request.user.id, request.branchIds?.length === 1 ? request.branchIds[0] : null
  )));
});

export const reviewPurchaseRequisition = asyncHandler(async (request, response) => {
  response.json(successResponse(await purchaseRequisitionService.review(request.params.id, request.body, request.user.id)));
});

export const recordPurchaseRfqQuote = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await purchaseRequisitionService.recordQuote(
    request.params.id, request.body, request.user.id
  )));
});
