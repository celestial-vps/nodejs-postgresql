import * as roleService from '../services/user-role-service.js';
import { userRoleDto } from '../mappers/user-role-mapper.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const list = asyncHandler(async (request, response) => {
  const roles = await roleService.listRoles();
  response.json(successResponse(roles.map(userRoleDto)));
});

export const create = asyncHandler(async (request, response) => {
  const role = await roleService.createRole(request.body, request.user);
  response.status(201).json(successResponse(userRoleDto(role)));
});

export const update = asyncHandler(async (request, response) => {
  const role = await roleService.updateRole(request.params.id, request.body, request.user);
  response.json(successResponse(userRoleDto(role)));
});
