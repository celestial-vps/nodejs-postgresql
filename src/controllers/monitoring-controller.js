import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { readRecentErrorLogs } from '../utils/error-logger.js';
import { operationsMonitoringService } from '../services/operations-monitoring-service.js';

export const listRecentErrors = asyncHandler(async (_request, response) => {
  response.json(successResponse(await readRecentErrorLogs()));
});

export const getOperationalStatus = asyncHandler(async (_request, response) => {
  response.json(successResponse(await operationsMonitoringService.getStatus()));
});

export const sendOperationalAlertTest = asyncHandler(async (_request, response) => {
  response.json(successResponse(await operationsMonitoringService.sendTestAlert()));
});
