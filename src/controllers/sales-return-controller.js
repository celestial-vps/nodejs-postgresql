import {
  createSalesReturn,
  getReturnableSale,
  listSalesReturns
} from '../services/sales-return-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const getReturnableSaleDetails = asyncHandler(async (request, response) => {
  response.json(successResponse(await getReturnableSale(request.params.saleId)));
});

export const listReturns = asyncHandler(async (request, response) => {
  response.json(successResponse(await listSalesReturns(request.validatedQuery)));
});

export const createReturn = asyncHandler(async (request, response) => {
  const saleReturn = await createSalesReturn({
    saleId: request.params.saleId,
    input: request.body,
    actorId: request.user.id,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(201).json(successResponse(saleReturn));
});
