import { createUser, deactivateUser, listUserPage, updateUser } from '../services/user-service.js';
import { userDto } from '../mappers/user-mapper.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const create = asyncHandler(async (request, response) => {
  const user = await createUser(request.body);
  response.status(201).json(successResponse(userDto(user)));
});

export const list = asyncHandler(async (request, response) => {
  response.json(await listUserPage(request.validatedQuery));
});

export const update = asyncHandler(async (request, response) => {
  response.json(successResponse(userDto(await updateUser(request.params.id, request.body))));
});

export const remove = asyncHandler(async (request, response) => {
  response.json(successResponse(userDto(await deactivateUser(request.params.id))));
});
