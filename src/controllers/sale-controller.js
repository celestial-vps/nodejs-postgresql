import * as saleService from '../services/sale-service.js';
import { saleDto } from '../dto/sale-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { posRiskControlService } from '../services/pos-risk-control-service.js';
import { resendSaleReceipt } from '../services/sale-receipt-service.js';

export const create = asyncHandler(async (request, response) => {
  const sale = await saleService.createSale({
    input: request.body,
    userId: request.user.id,
    requester: request.user,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(sale.status === 'waiting' ? 202 : 200).json(successResponse(saleDto(sale)));
});

export const createSplitBill = asyncHandler(async (request, response) => {
  const result = await saleService.createSplitBill({
    input: request.body,
    userId: request.user.id,
    requester: request.user,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  response.status(200).json(successResponse({
    splitBillGroupId: result.splitBillGroupId,
    sales: result.sales.map(saleDto)
  }));
});

export const get = asyncHandler(async (request, response) => {
  const sale = await saleService.getSale(request.params.id, request.user);
  response.json(successResponse(saleDto(sale)));
});

export const listMine = asyncHandler(async (request, response) => {
  const result = await saleService.listMySales(request.user.id, request.validatedQuery);
  response.json({
    ...result,
    data: result.data.map(saleDto)
  });
});

export const searchSales = asyncHandler(async (request, response) => {
  const sales = await saleService.searchSales(request.validatedQuery, request.branchIds);
  response.json(successResponse(sales.map(saleDto)));
});

export const resendReceipt = asyncHandler(async (request, response) => {
  response.status(202).json(successResponse(await resendSaleReceipt(request.params.id)));
});

export const requestVoid = asyncHandler(async (request, response) => {
  const result = await posRiskControlService.requestSaleVoid({
    saleId: request.params.id,
    reason: request.body.reason,
    actor: request.user
  });
  response.status(201).json(successResponse(result));
});

export const listVoidRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRiskControlService.listSaleVoidRequests(request.validatedQuery, request.branchIds)));
});

export const decideVoidRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRiskControlService.decideSaleVoid({
    id: request.params.id,
    ...request.body,
    actorId: request.user.id,
    branchIds: request.branchIds
  })));
});

export const listTransactionAnomalies = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRiskControlService.listAnomalies(request.validatedQuery, request.branchIds)));
});

export const reviewTransactionAnomaly = asyncHandler(async (request, response) => {
  response.json(successResponse(await posRiskControlService.reviewAnomaly({
    ...request.body,
    actorId: request.user.id,
    branchIds: request.branchIds
  })));
});
