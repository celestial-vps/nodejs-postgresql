import { paymentDisputeService } from '../services/payment-dispute-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listPaymentDisputes = asyncHandler(async (request, response) => {
  response.json(successResponse(await paymentDisputeService.list(request.validatedQuery)));
});

export const createPaymentDispute = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await paymentDisputeService.create(request.body, request.user.id)));
});

export const changePaymentDisputeStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await paymentDisputeService.changeStatus({
    id: request.params.id,
    ...request.body
  }, request.user.id)));
});
