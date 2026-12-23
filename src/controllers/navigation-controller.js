import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { listMenusForRole, listNavigationCatalog, replaceRoleMenus } from '../services/navigation-menu-service.js';

export const getMyNavigationMenus = asyncHandler(async (request, response) => {
  response.json(successResponse(await listMenusForRole(request.user.role)));
});

export const getNavigationCatalog = asyncHandler(async (_request, response) => {
  response.json(successResponse(await listNavigationCatalog()));
});

export const saveRoleNavigationMenus = asyncHandler(async (request, response) => {
  response.json(successResponse(await replaceRoleMenus(
    request.params.roleId,
    request.body.menuAssignments ?? request.body.menuKeys,
    request.user,
  )));
});
