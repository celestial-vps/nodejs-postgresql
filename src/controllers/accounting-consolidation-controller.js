import { accountingConsolidationService } from '../services/accounting-consolidation-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listConsolidationEntities = asyncHandler(async (_request, response) => response.json(successResponse(await accountingConsolidationService.listEntities())));
export const createConsolidationEntity = asyncHandler(async (request, response) => response.status(201).json(successResponse(await accountingConsolidationService.saveEntity(request.body, request.user.id))));
export const updateConsolidationEntity = asyncHandler(async (request, response) => response.json(successResponse(await accountingConsolidationService.saveEntity(request.body, request.user.id, request.params.id))));
export const getConsolidatedTrialBalance = asyncHandler(async (request, response) => response.json(successResponse(await accountingConsolidationService.trialBalance(request.validatedQuery))));
export const listIntercompanyEliminations = asyncHandler(async (request,response) => response.json(successResponse(await accountingConsolidationService.listEliminations(request.validatedQuery.entityId))));
export const createIntercompanyElimination = asyncHandler(async (request,response) => response.status(201).json(successResponse(await accountingConsolidationService.createElimination(request.body,request.user.id))));
