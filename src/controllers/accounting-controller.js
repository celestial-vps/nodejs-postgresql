import { accountingService } from '../services/accounting-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const dashboard = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.dashboard(request.validatedQuery)));
});

export const forecastCashFlow = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.forecastCashFlow(request.validatedQuery)));
});

export const simulateFinancialScenario = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.simulateFinancialScenario(request.validatedQuery)));
});

export const listAccounts = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listAccounts()));
});

export const createAccount = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await accountingService.createAccount(request.body)));
});

export const updateAccount = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.updateAccount(request.params.id, request.body)));
});

export const listJournals = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listJournals(request.validatedQuery)));
});

export const createJournal = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await accountingService.createJournal(request.body, request.user.id)));
});

export const createOpeningBalance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createOpeningBalance(request.body, request.user.id)
  ));
});

export const createCashTransaction = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createCashTransaction(request.body, request.user.id)
  ));
});

export const createExpense = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createExpense(request.body, request.user.id)
  ));
});

export const listOpenItems = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listOpenItems(request.params.kind)));
});

export const getReceivablesAging = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.receivablesAging(request.validatedQuery.asOf)));
});

export const recordReceivableFollowUp = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.recordReceivableFollowUp(request.params.id, request.body, request.user.id)
  ));
});

export const createReceivable = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createReceivable(request.body, request.user.id)
  ));
});

export const settleOpenItem = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.settleOpenItem(request.params.id, request.body, request.user.id)
  ));
});

export const listParties = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listParties(request.params.kind)));
});

export const listAssets = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listAssets()));
});

export const capitalizeAsset = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.capitalizeAsset(request.params.id, request.body, request.user.id)
  ));
});

export const configureAsset = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.configureAsset(request.params.id, request.body)));
});

export const postAssetDepreciation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.postAssetDepreciation(request.params.id, request.body, request.user.id)
  ));
});

export const getSettings = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.getSettings()));
});

export const getPosSettings = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.getPosSettings()));
});

export const updateSettings = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.updateSettings(request.body)));
});

export const listPeriods = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listPeriods()));
});

export const closePeriod = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await accountingService.closePeriod(request.body, request.user.id)));
});

export const reopenPeriod = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingService.reopenPeriod(request.params.id, request.body.reason, request.user.id)
  ));
});

export const report = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.report(request.params.type, request.validatedQuery)));
});
