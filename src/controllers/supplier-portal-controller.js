import { supplierPortalService } from '../services/supplier-portal-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listSupplierPurchaseOrders = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierPortalService.listPurchaseOrders(
    request.user.id,
    request.validatedQuery
  )));
});

export const respondToSupplierPurchaseOrder = asyncHandler(async (request, response) => {
  const result = await supplierPortalService.respond({
    userId: request.user.id,
    purchaseOrderId: request.params.purchaseOrderId,
    input: request.body,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(201).json(successResponse(result));
});
