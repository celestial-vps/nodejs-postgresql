import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { listMenusForRole } from '../services/navigation-menu-service.js';

export const getMyNavigationMenus = asyncHandler(async (request, response) => {
  response.json(successResponse(await listMenusForRole(request.user.role)));
});
