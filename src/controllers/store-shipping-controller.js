import { storeShippingService } from '../services/store-shipping-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const quoteShipping = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeShippingService.quote(request.body)));
});
export const listShippingZones = asyncHandler(async (_request, response) => {
  response.json(successResponse(await storeShippingService.listZones()));
});
export const createShippingZone = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeShippingService.saveZone(request.body)));
});
export const updateShippingZone = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeShippingService.saveZone(request.body, request.params.id)));
});
