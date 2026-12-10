import { createUser, deactivateUser, listBranchAccessHistory, listUserPage, updateUser } from '../services/user-service.js';
import { resetUserAccess } from '../services/auth-service.js';
import { userDto } from '../mappers/user-mapper.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { listUserBranchPermissions, replaceUserBranchPermissions } from '../services/branch-permission-service.js';

export const create = asyncHandler(async (request, response) => {
  const user = await createUser(request.body, request.user);
  response.status(201).json(successResponse(userDto(user)));
});

export const list = asyncHandler(async (request, response) => {
  response.json(await listUserPage(request.validatedQuery));
});

export const update = asyncHandler(async (request, response) => {
  response.json(successResponse(userDto(await updateUser(request.params.id, request.body, request.user))));
});

export const remove = asyncHandler(async (request, response) => {
  response.json(successResponse(userDto(await deactivateUser(request.params.id, request.user))));
});

export const branchAccessHistory = asyncHandler(async (request, response) => {
  const history = await listBranchAccessHistory(request.params.id);
  response.json(successResponse(history));
});

export const branchPermissions = asyncHandler(async (request, response) => {
  response.json(successResponse(await listUserBranchPermissions(request.params.id)));
});

export const updateBranchPermissions = asyncHandler(async (request, response) => {
  response.json(successResponse(await replaceUserBranchPermissions(
    request.params.id,
    request.body,
    request.user
  )));
});

export const resetAccess = asyncHandler(async (request, response) => {
  response.json(successResponse(await resetUserAccess({
    actorId: request.user.id,
    userId: request.params.id,
    ...request.body
  })));
});
