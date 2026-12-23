import { manualTaxSubmissionService } from '../services/manual-tax-submission-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listManualTaxSubmissions = asyncHandler(async (_request, response) => {
  response.json(successResponse(await manualTaxSubmissionService.list()));
});
export const createManualTaxSubmission = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await manualTaxSubmissionService.create(request.body, request.user.id)));
});
export const updateManualTaxSubmission = asyncHandler(async (request, response) => {
  response.json(successResponse(await manualTaxSubmissionService.update(request.params.id, request.body)));
});
