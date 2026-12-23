import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { vendorProductPriceService } from '../services/vendor-product-price-service.js';
export const list = asyncHandler(async (request, response) => {
  response.json(successResponse(await vendorProductPriceService.list(request.params.id)));
});
export const upsert = asyncHandler(async (request, response) => {
  response.json(successResponse(await vendorProductPriceService.upsert(request.params.id, request.body)));
});
