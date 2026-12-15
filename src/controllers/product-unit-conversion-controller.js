import { productUnitConversionService } from '../services/product-unit-conversion-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const list = asyncHandler(async (request, response) => {
  const rows = await productUnitConversionService.list(request.params.id);
  response.json(successResponse(rows));
});

export const create = asyncHandler(async (request, response) => {
  const row = await productUnitConversionService.create(request.params.id, request.body);
  response.status(201).json(successResponse(row));
});

export const deactivate = asyncHandler(async (request, response) => {
  await productUnitConversionService.deactivate(request.params.id, request.params.conversionId);
  response.status(204).end();
});
