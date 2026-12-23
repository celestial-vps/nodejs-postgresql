import { notificationRoutingService } from '../services/notification-routing-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { AppError } from '../utils/errors.js';

export const listNotificationRoutingRules = asyncHandler(async (_request, response) => {
  response.json(successResponse(await notificationRoutingService.list()));
});
export const updateNotificationRoutingRule = asyncHandler(async (request, response) => {
  const row = await notificationRoutingService.update(request.params.id, request.body.active, request.user.id);
  if (!row) throw new AppError(404, 'NOTIFICATION_RULE_NOT_FOUND', 'Aturan notifikasi tidak ditemukan');
  response.json(successResponse(row));
});
