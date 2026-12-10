import { scheduledCustomReportService } from '../services/scheduled-custom-report-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listScheduledCustomReports = asyncHandler(async (request, response) => {
  response.json(successResponse(await scheduledCustomReportService.list({
    ...request.validatedQuery, branchIds: request.branchIds, userId: request.user.id
  })));
});

export const createScheduledCustomReport = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await scheduledCustomReportService.create(
    request.body,
    request.user.id
  )));
});

export const deactivateScheduledCustomReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await scheduledCustomReportService.deactivate(
    request.params.id, request.user.id, request.branchIds
  )));
});
