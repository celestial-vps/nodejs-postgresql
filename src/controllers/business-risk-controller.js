import { businessRiskService } from '../services/business-risk-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listBusinessRisks = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessRiskService.listRisks(request.branchIds)));
});

export const createBusinessRisk = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await businessRiskService.createRisk(request.body, request.user.id, request.branchIds)));
});

export const updateBusinessRisk = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessRiskService.updateRisk(request.params.id, request.body, request.user.id, request.branchIds)));
});

export const getBusinessRiskHistory = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessRiskService.riskHistory(request.params.id, request.branchIds)));
});

export const getBusinessDependencyMap = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessRiskService.dependencyMap(request.branchIds)));
});

export const simulateWarehouseClosure = asyncHandler(async (request, response) => {
  response.json(successResponse(await businessRiskService.simulateWarehouseClosure(request.body.warehouseId, request.branchIds)));
});

export const simulateBranchClosure = asyncHandler(async (request, response) => {
  const { branchId, ...assumptions } = request.body;
  response.json(successResponse(await businessRiskService.simulateBranchClosure(branchId, assumptions, request.branchIds)));
});
