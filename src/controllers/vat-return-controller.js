import { vatReturnService } from '../services/vat-return-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const getVatReturn = asyncHandler(async (request, response) => {
  response.json(successResponse(await vatReturnService.getVatReturn(request.validatedQuery.period)));
});
export const listVatInputInvoices = asyncHandler(async (request, response) => {
  response.json(successResponse(await vatReturnService.listInputInvoices(request.validatedQuery)));
});
export const createVatInputInvoice = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await vatReturnService.createInputInvoice(request.body, request.user.id)));
});
export const voidVatInputInvoice = asyncHandler(async (request, response) => {
  response.json(successResponse(await vatReturnService.voidInputInvoice(request.params.id, request.body.reason, request.user.id)));
});
