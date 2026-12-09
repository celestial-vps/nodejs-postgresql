import { posProductivityService } from '../services/pos-productivity-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const requirePosTraining = (permissionKey) => asyncHandler(async (request, _response, next) => {
  if (request.user?.role !== 'admin') {
    await posProductivityService.assertPermissionTrained(request.user.id, permissionKey);
  }
  return next();
});
