import {
  createSalesReturn,
  getReturnableSale,
  getReturnableSaleForCustomer,
  listMySalesReturns,
  listSalesReturns
} from '../services/sales-return-service.js';
import { customerReturnRequestService } from '../services/customer-return-request-service.js';
import { salesExchangeService } from '../services/sales-exchange-service.js';
import { assertUserCanAccessSale } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const createCustomerReturnRequest = asyncHandler(async (request, response) => {
  const result = await customerReturnRequestService.createMine(
    request.user.id,
    request.params.saleId,
    request.body,
    request.validatedHeaders.idempotencyKey
  );
  response.status(201).json(successResponse(result));
});

export const listMyCustomerReturnRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerReturnRequestService.listMine(
    request.user.id,
    request.validatedQuery
  )));
});

export const listCustomerReturnRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerReturnRequestService.listAll(request.validatedQuery, request.branchIds)));
});

export const reviewCustomerReturnRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerReturnRequestService.review(
    request.params.requestId,
    request.body,
    request.user.id,
    request.branchIds
  )));
});

export const getReturnableSaleDetails = asyncHandler(async (request, response) => {
  const sale = request.user.role === 'customer'
    ? await getReturnableSaleForCustomer(request.params.saleId, request.user.id)
    : await getReturnableSale(request.params.saleId);
  response.json(successResponse(sale));
});

export const listReturns = asyncHandler(async (request, response) => {
  response.json(successResponse(await listSalesReturns({ ...request.validatedQuery, branchIds: request.branchIds })));
});

export const listMyReturns = asyncHandler(async (request, response) => {
  response.json(successResponse(await listMySalesReturns(request.user.id, request.validatedQuery)));
});

export const createReturn = asyncHandler(async (request, response) => {
  await assertUserCanAccessSale(request.user, request.params.saleId);
  const saleReturn = await createSalesReturn({
    saleId: request.params.saleId,
    input: request.body,
    actorId: request.user.id,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(201).json(successResponse(saleReturn));
});

export const createExchange = asyncHandler(async (request, response) => {
  await assertUserCanAccessSale(request.user, request.params.saleId);
  const exchange = await salesExchangeService.create({
    sourceSaleId: request.params.saleId,
    input: request.body,
    actorId: request.user.id,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(201).json(successResponse(exchange));
});
