import { supplierCostApprovalService } from '../services/supplier-cost-approval-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listSupplierCostChanges = asyncHandler(async (request, response) => {
  const data = await supplierCostApprovalService.list(request.query.status);
  response.json({ data });
});

export const requestSupplierCostChange = asyncHandler(async (request, response) => {
  const data = await supplierCostApprovalService.request(
    request.params.rawMaterialId,
    request.body,
    request.user.id
  );
  response.status(201).json(successResponse(data));
});

export const reviewSupplierCostChange = asyncHandler(async (request, response) => {
  const data = await supplierCostApprovalService.review(
    request.params.id,
    request.body,
    request.user.id
  );
  response.json(successResponse(data));
});
