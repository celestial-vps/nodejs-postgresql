import { hrWorkforcePlanningService } from '../services/hr-workforce-planning-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listSchedule = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listSchedule(request.validatedQuery))));
export const listRequirements = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listRequirements(request.validatedQuery.branchId))));
export const setRequirement = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.setRequirement(request.body, request.user.id))));
export const coverageReport = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.coverageReport(request.validatedQuery))));
export const createShiftAssignment = asyncHandler(async (request, response) => response.status(201).json(successResponse(await hrWorkforcePlanningService.createShiftAssignment(request.body, request.user.id))));
export const generateRecurringRoster = asyncHandler(async (request, response) => response.status(201).json(successResponse(await hrWorkforcePlanningService.generateRecurringRoster(request.body, request.user.id))));
export const listMySchedule = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listMySchedule(request.user.id, request.validatedQuery))));
export const listSwapOptions = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listSwapOptions(request.user.id, request.validatedQuery))));
export const listMySwapRequests = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listSwapRequests(request.user.id))));
export const createMySwapRequest = asyncHandler(async (request, response) => response.status(201).json(successResponse(await hrWorkforcePlanningService.createSwapRequest(request.user.id, request.body))));
export const listSwapRequests = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.listSwapRequests(request.user.id, request.user.role === 'admin'))));
export const decideSwapRequest = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.decideSwapRequest(request.params.id, request.user.id, request.user.role, request.body))));
export const setOvertimeBudget = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.setOvertimeBudget(request.body, request.user.id))));
export const overtimeBudgetReport = asyncHandler(async (request, response) => response.json(successResponse(await hrWorkforcePlanningService.overtimeBudgetReport(request.validatedQuery))));
