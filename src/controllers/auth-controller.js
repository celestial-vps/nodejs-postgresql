import * as authService from '../services/auth-service.js';
import { createUser, registerCustomer } from '../services/user-service.js';
import { userDto } from '../mappers/user-mapper.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const register = asyncHandler(async (request, response) => {
  const user = await createUser({ ...request.body, active: true });
  response.status(201).json(successResponse(userDto(user)));
});

export const registerCustomerAccount = asyncHandler(async (request, response) => {
  const user = await registerCustomer(request.body);
  response.status(201).json(successResponse(userDto(user)));
});

export const login = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.login(request.body, {
    userAgent: request.get('user-agent'),
    ipAddress: request.ip
  })));
});

export const completeMfaLogin = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.completeMfaLogin(request.body, {
    userAgent: request.get('user-agent'),
    ipAddress: request.ip
  })));
});

export const refresh = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.refresh(request.body.refreshToken)));
});

export const logout = asyncHandler(async (request, response) => {
  await authService.logout(request.user.sessionId);
  response.json(successResponse());
});

export const getMfaStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.getMfaStatus(request.user.id)));
});

export const getMyRolePermissions = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.getRolePermissions(request.user.role)));
});

export const startMfaEnrollment = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.startMfaEnrollment({
    userId: request.user.id,
    password: request.body.password
  })));
});

export const confirmMfaEnrollment = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.confirmMfaEnrollment({
    userId: request.user.id,
    currentSessionId: request.user.sessionId,
    code: request.body.code
  })));
});

export const regenerateMfaRecoveryCodes = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.regenerateMfaRecoveryCodes({
    userId: request.user.id,
    ...request.body
  })));
});

export const disableMfa = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.disableMfa({
    userId: request.user.id,
    ...request.body
  })));
});

export const listSessions = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.listSessions(
    request.user.id,
    request.user.sessionId
  )));
});

export const revokeOwnSession = asyncHandler(async (request, response) => {
  response.json(successResponse(await authService.revokeOwnSession({
    userId: request.user.id,
    sessionId: request.params.id,
    currentSessionId: request.user.sessionId
  })));
});
