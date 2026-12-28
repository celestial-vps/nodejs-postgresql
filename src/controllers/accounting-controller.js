import { runOnReadReplica } from '../utils/read-replica.js';
import { accountingService } from '../services/accounting-service.js';
import { accountingRecurringJournalService } from '../services/accounting-recurring-journal-service.js';
import { accountingCloseChecklistService } from '../services/accounting-close-checklist-service.js';
import { bankReconciliationService } from '../services/bank-reconciliation-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { payablesAgingService } from '../services/payables-aging-service.js';

export const dashboard = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.dashboard(request.validatedQuery)));
});

export const listFxRates = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listFxRates(request.validatedQuery.currencyCode)));
});

export const saveFxRate = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.saveFxRate(request.body, request.user.id)
  ));
});

export const revalueForeignCurrency = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.revalueForeignCurrency(request.body, request.user.id)
  ));
});

export const previewBankReconciliation = asyncHandler(async (request, response) => {
  response.json(successResponse(await bankReconciliationService.preview(request.body)));
});

export const saveBankReconciliation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await bankReconciliationService.save(request.body, request.user.id)
  ));
});

export const listBankReconciliations = asyncHandler(async (_request, response) => {
  response.json(successResponse(await bankReconciliationService.list()));
});

export const listBankReconciliationLines = asyncHandler(async (request, response) => {
  response.json(successResponse(await bankReconciliationService.listLines(request.params.reconciliationId)));
});

export const matchBankReconciliationLine = asyncHandler(async (request, response) => {
  response.json(successResponse(await bankReconciliationService.matchLine(
    request.params.reconciliationId,
    request.params.lineId,
    request.body.journalLineId,
    request.user.id
  )));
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
  response.json(successResponse(await accountingService.listJournals(request.validatedQuery, request.branchIds)));
});

export const createJournal = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await accountingService.createJournal(request.body, request.user.id, request.branchIds)));
});

export const listUnpostedJournalDrafts = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listUnpostedJournalDrafts(request.branchIds)));
});

export const createJournalDraft = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createJournalDraft(request.body, request.user.id, request.branchIds)
  ));
});

export const reverseJournal = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.reverseJournal(request.params.id, request.body, request.user.id, request.branchIds)
  ));
});
export const postJournalDraft = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingService.postJournalDraft(request.params.id, request.user.id, request.branchIds)
  ));
});

export const listRecurringJournals = asyncHandler(async (_request, response) => {
  response.json(successResponse(await accountingRecurringJournalService.list()));
});

export const createRecurringJournal = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingRecurringJournalService.create(request.body, request.user.id)
  ));
});

export const updateRecurringJournal = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingRecurringJournalService.setActive(request.params.id, request.body.active)
  ));
});

export const processDueRecurringJournals = asyncHandler(async (request, response) => {
  const asOf = request.body.asOf ?? new Date().toISOString().slice(0, 10);
  response.json(successResponse(
    await accountingRecurringJournalService.processDue(asOf, request.user.id)
  ));
});

export const createOpeningBalance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createOpeningBalance(request.body, request.user.id, request.branchIds)
  ));
});

export const createCashTransaction = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createCashTransaction(request.body, request.user.id, request.branchIds)
  ));
});

export const createExpense = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingService.createExpense(request.body, request.user.id, request.branchIds)
  ));
});

export const listOpenItems = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listOpenItems(request.params.kind)));
});

export const getPayablesAging = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => payablesAgingService.report(request.validatedQuery))));
});
export const getReceivablesAging = asyncHandler(async (request, response) => {
  response.json(successResponse(await runOnReadReplica(() => accountingService.receivablesAging(request.validatedQuery.asOf))));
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

export const listTaxWithholdings = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingService.listTaxWithholdings(request.validatedQuery)));
});
export const setWithholdingCertificate = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingService.setWithholdingCertificate(request.params.id, request.body.certificateNumber)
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

export const getCloseChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await accountingCloseChecklistService.getByRange(request.validatedQuery)));
});

export const createCloseChecklist = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await accountingCloseChecklistService.create(request.body, request.user.id)
  ));
});

export const completeCloseChecklistTask = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingCloseChecklistService.completeTask(
      request.params.checklistId,
      request.params.taskId,
      request.body,
      request.user.id
    )
  ));
});

export const reviewCloseChecklistTask = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await accountingCloseChecklistService.reviewTask(
      request.params.checklistId,
      request.params.taskId,
      request.body,
      request.user.id
    )
  ));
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
  response.json(successResponse(await runOnReadReplica(() => accountingService.report(request.params.type, request.validatedQuery))));
});
