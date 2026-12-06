import { asyncHandler } from '../utils/async-handler.js';
import * as pushDeviceService from '../services/push-device-service.js';
import { successResponse } from '../utils/api-response.js';

export const registerDevice = asyncHandler(async (request, response) => {
  await pushDeviceService.registerPushDevice(request.user.id, request.body);
  response.json(successResponse());
});

export const removeDevice = asyncHandler(async (request, response) => {
  await pushDeviceService.removePushDevice(request.user.id, request.body.token);
  response.json(successResponse());
});
