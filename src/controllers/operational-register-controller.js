import { getOperationalRegisterModule } from '../config/operational-register-modules.js';
import { operationalRegisterService } from '../services/operational-register-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const attachOperationalModule = (request, response, next) => {
  try {
    request.operationalModule = getOperationalRegisterModule(request.params.moduleKey);
    return next();
  } catch (error) {
    return next(error);
  }
};

export const getOperationalModuleConfig = asyncHandler(async (request, response) => {
  const { key, label, group, fields } = request.operationalModule;
  response.json(successResponse({ key, label, group, fields }));
});

export const listOperationalRecords = asyncHandler(async (request, response) => {
  response.json(successResponse(await operationalRegisterService.list(request.operationalModule, request.validatedQuery.status)));
});

export const createOperationalRecord = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await operationalRegisterService.create(
    request.operationalModule, request.body, request.user.id
  )));
});

export const lookupOperationalReference = asyncHandler(async (request, response) => {
  response.json(successResponse(await operationalRegisterService.lookup(
    request.operationalModule, request.params.fieldKey, request.validatedQuery.search
  )));
});
export const reviewOperationalRecord = asyncHandler(async (request, response) => {
  response.json(successResponse(await operationalRegisterService.review(
    request.operationalModule, request.params.id, request.body, request.user.id
  )));
});
