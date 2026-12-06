import * as saleService from '../services/sale-service.js';
import { saleDto } from '../dto/sale-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const create = asyncHandler(async (request, response) => {
  const sale = await saleService.createSale({
    input: request.body,
    userId: request.user.id,
    requester: request.user,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(sale.status === 'waiting' ? 202 : 200).json(successResponse(saleDto(sale)));
});

export const get = asyncHandler(async (request, response) => {
  const sale = await saleService.getSale(request.params.id, request.user);
  response.json(successResponse(saleDto(sale)));
});
