import { storeOperationsReportService as service } from '../services/store-operations-report-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
export const getMaintenanceBacklog = asyncHandler(async (request, response) => {
  response.json(successResponse(await service.maintenanceBacklog(request.validatedQuery, request.user, request.branchIds ?? [])));
});
export const getWasteSummary = asyncHandler(async (request, response) => {
  response.json(successResponse(await service.wasteSummary(request.validatedQuery, request.user, request.branchIds ?? [])));
});
