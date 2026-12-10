import { erpService } from '../services/erp-service.js';
import { inventoryApprovalService } from '../services/inventory-approval-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listPurchases = asyncHandler(async (request, response) => {
  response.json(await erpService.listPurchases(request.validatedQuery ?? request.body, request.branchIds));
});

export const createPurchase = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await erpService.createPurchase(request.body, request.user.id, request.branchIds)));
});

export const listLosses = asyncHandler(async (request, response) => {
  response.json(await erpService.listLosses(request.validatedQuery ?? request.body, request.branchIds));
});

export const createLoss = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await inventoryApprovalService.createRequest(
    'writeoff', request.body, request.user.id, request.branchIds
  )));
});

export const salesReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await erpService.reportSales({
    ...request.validatedQuery,
    branchIds: request.branchIds
  })));
});
export const purchasesReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await erpService.reportPurchases({ ...request.validatedQuery, branchIds: request.branchIds })));
});
export const rawMaterialsReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await erpService.reportRawMaterials(request.branchIds)));
});
export const equipmentReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await erpService.reportEquipment(request.branchIds)));
});
export const profitLossReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await erpService.reportProfitLoss({ ...request.validatedQuery, branchIds: request.branchIds })));
});
