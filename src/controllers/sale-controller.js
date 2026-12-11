import * as saleService from '../services/sale-service.js';
import { saleDto } from '../dto/sale-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { posRiskControlService } from '../services/pos-risk-control-service.js';
import { resendSaleReceipt } from '../services/sale-receipt-service.js';
import { integrationService } from '../services/integration-service.js';
import { saleOperationsService } from '../services/sale-operations-service.js';

export const create = asyncHandler(async (request, response) => {
  const sale = await saleService.createSale({
    input: request.body,
    userId: request.user.id,
    requester: request.user,
    idempotencyKey: request.validatedHeaders.idempotencyKey
  });
  void integrationService.dispatch('sale.created', {
    id: sale.id,
    status: sale.status,
    channel: sale.channel ?? 'in_store',
    total: sale.total,
    createdAt: sale.createdAt
  }).catch(() => {});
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

export const handoffOpenSale = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.handoff({
    saleId: request.params.id, toShiftId: request.body.toShiftId, reason: request.body.reason,
    actorId: request.user.id, branchIds: request.branchIds
  })));
});

export const listSaleHandoffTargets = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.handoffTargets(request.branchIds)));
});

export const listPendingSaleHandoffs = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.pendingHandoffs(request.user.id, request.branchIds)));
});

export const decideSaleHandoff = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.decideHandoff({
    handoffId: request.params.handoffId, actorId: request.user.id,
    decision: request.body.decision, decisionNote: request.body.decisionNote, branchIds: request.branchIds
  })));
});

export const listSaleHandoffs = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.handoffHistory(request.params.id, request.branchIds)));
});

export const addSaleInternalNote = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await saleOperationsService.addNote({
    saleId: request.params.id, note: request.body.note, actorId: request.user.id
  })));
});

export const listSaleInternalNotes = asyncHandler(async (request, response) => {
  response.json(successResponse(await saleOperationsService.listNotes(request.params.id)));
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
