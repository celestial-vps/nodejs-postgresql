import { supplierFinanceService } from '../services/supplier-finance-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const previewStatement = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierFinanceService.previewStatement(request.body)));
});
export const reconcileStatement = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await supplierFinanceService.reconcileStatement(request.body, request.user.id)));
});
export const listReconciliations = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierFinanceService.listReconciliations(request.validatedQuery.limit)));
});
export const createPaymentBatch = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await supplierFinanceService.createPaymentBatch(request.body, request.user.id)));
});
export const reviewPaymentBatch = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierFinanceService.reviewPaymentBatch(request.params.id, request.user.id)));
});
