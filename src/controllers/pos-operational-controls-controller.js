import { posOperationalControlsService } from '../services/pos-operational-controls-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listCashFunds = asyncHandler(async (request, response) => {
  response.json(successResponse(await posOperationalControlsService.listCashFunds(request.branchIds)));
});

export const createCashFund = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.createCashFund(request.body, request.user.id, request.branchIds)
  ));
});

export const postCashFundTransaction = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.postCashFundTransaction({
      fundId: request.params.id,
      ...request.body
    }, request.user.id, request.branchIds)
  ));
});

export const listCashFundTransactions = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listCashFundTransactions(
      request.params.id,
      request.validatedQuery.limit,
      request.branchIds
    )
  ));
});

export const listCashHandoffs = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listCashHandoffs(request.validatedQuery, request.branchIds)
  ));
});

export const createCashHandoff = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.createCashHandoff(request.body, request.user.id, request.branchIds)
  ));
});

export const decideCashHandoff = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.decideCashHandoff(request.params.id, {
      ...request.body,
      actorId: request.user.id,
      branchIds: request.branchIds
    })
  ));
});

export const importBankStatement = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.importBankStatement({
      ...request.body,
      actorId: request.user.id
    })
  ));
});

export const listBankStatements = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listBankStatements(request.validatedQuery.limit)
  ));
});

export const listBankStatementRows = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.getBankStatementRows(request.params.id)
  ));
});

export const createPickupSlot = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.createPickupSlot(request.body, request.user.id, request.branchIds)
  ));
});

export const listPickupSlots = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listPickupSlots(request.validatedQuery, request.user.role === 'admin' ? request.branchIds : null)
  ));
});
