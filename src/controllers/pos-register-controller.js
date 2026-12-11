import { posRegisterService } from '../services/pos-register-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listRegisters = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRegisterService.listRegisters(request.user)));
});

export const createRegister = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posRegisterService.createRegister(request.body, request.user)
  ));
});

export const updateRegister = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.updateRegister(request.params.id, request.body, request.user)
  ));
});

export const deactivateRegister = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.deactivateRegister(request.params.id, request.user)
  ));
});

export const getPreferences = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.getPreferences(request.params.id, request.user)
  ));
});

export const getPeripherals = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRegisterService.getPeripherals(request.params.id, request.user)));
});
export const updatePeripherals = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRegisterService.updatePeripherals(request.params.id, request.body.peripherals, request.user)));
});
export const peripheralHeartbeat = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRegisterService.peripheralHeartbeat(request.params.id, request.params.deviceId, request.body.status, request.user)));
});

export const updatePreferences = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.updatePreferences(request.params.id, request.body.preferences, request.user)
  ));
});

export const getFavorites = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.getFavorites(request.params.id, request.user)
  ));
});

export const updateFavorites = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posRegisterService.updateFavorites(request.params.id, request.body, request.user)
  ));
});
