import { platformGovernanceService } from '../services/platform-governance-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { apiCatalog } from '../config/api-catalog.js';

export const listFeatureFlags = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.listFeatureFlags(request.validatedQuery.branchId))));
export const setFeatureFlag = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.setFeatureFlag(request.body, request.user.id))));
export const evaluateFeatureFlag = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.evaluateFeatureFlag(request.body, request.user.id))));
export const listCustomFields = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.listCustomFields(request.validatedQuery.entityType))));
export const createCustomField = asyncHandler(async (request, response) => response.status(201).json(successResponse(await platformGovernanceService.createCustomField(request.body, request.user.id))));
export const getCustomValues = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.getCustomValues(request.params.entityType, request.params.recordId))));
export const setCustomValues = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.setCustomValues(request.params.entityType, request.params.recordId, request.body.values, request.user.id))));
export const schemaDrift = asyncHandler(async (request, response) => response.json(successResponse(await platformGovernanceService.schemaDrift())));
export const getApiCatalog = asyncHandler(async (request, response) => response.json(successResponse(apiCatalog)));
