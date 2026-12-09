import { posOperationalControlsService } from '../services/pos-operational-controls-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listCashFunds = asyncHandler(async (_request, response) => {
  response.json(successResponse(await posOperationalControlsService.listCashFunds()));
});

export const createCashFund = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.createCashFund(request.body, request.user.id)
  ));
});

export const postCashFundTransaction = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.postCashFundTransaction({
      fundId: request.params.id,
      ...request.body
    }, request.user.id)
  ));
});

export const listCashFundTransactions = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listCashFundTransactions(
      request.params.id,
      request.validatedQuery.limit
    )
  ));
});

export const listCashHandoffs = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listCashHandoffs(request.validatedQuery)
  ));
});

export const createCashHandoff = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await posOperationalControlsService.createCashHandoff(request.body, request.user.id)
  ));
});

export const decideCashHandoff = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.decideCashHandoff(request.params.id, {
      ...request.body,
      actorId: request.user.id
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
    await posOperationalControlsService.createPickupSlot(request.body, request.user.id)
  ));
});

export const listPickupSlots = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await posOperationalControlsService.listPickupSlots(request.validatedQuery)
  ));
});
