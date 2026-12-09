import { notificationCenterService } from '../services/notification-center-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listMine = asyncHandler(async (request, response) => {
  response.json(successResponse(await notificationCenterService.listMine(
    request.user.id,
    request.validatedQuery
  )));
});

export const markRead = asyncHandler(async (request, response) => {
  response.json(successResponse(await notificationCenterService.markRead(
    request.user.id,
    request.params.id
  )));
});

export const markAllRead = asyncHandler(async (request, response) => {
  response.json(successResponse(await notificationCenterService.markAllRead(request.user.id)));
});
