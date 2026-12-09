import { customerPrivacyService } from '../services/customer-privacy-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const createMyPrivacyRequest = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await customerPrivacyService.createRequest(request.user, request.body)
  ));
});

export const listMyPrivacyRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.listRequests(request.user, request.validatedQuery)
  ));
});

export const exportMyCustomerData = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.exportCustomerData(request.user, request.validatedQuery.requestId)
  ));
});

export const listPrivacyRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.listRequests(request.user, request.validatedQuery)
  ));
});

export const reviewPrivacyRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.reviewRequest(request.params.id, {
      ...request.body,
      reviewerId: request.user.id
    })
  ));
});

export const completePrivacyRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.completeRequest(request.params.id, request.user.id)
  ));
});

export const listPrivacyRetentionPolicies = asyncHandler(async (_request, response) => {
  response.json(successResponse(await customerPrivacyService.listRetentionPolicies()));
});

export const listPrivacyRetentionCandidates = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.listRetentionCandidates(request.validatedQuery)
  ));
});

export const updatePrivacyRetentionPolicy = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.upsertRetentionPolicy({
      ...request.params,
      ...request.body,
      updatedBy: request.user.id
    })
  ));
});

export const redactExpiredSupportTicket = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await customerPrivacyService.redactExpiredSupportTicket(
      request.params.id,
      request.user.id,
      request.body.reason
    )
  ));
});
