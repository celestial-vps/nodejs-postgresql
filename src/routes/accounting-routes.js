import { Router } from 'express';

import {
  closePeriod,
  completeCloseChecklistTask,
  createCloseChecklist,
  listBankReconciliations,
  listBankReconciliationLines,
  listFxRates,
  matchBankReconciliationLine,
  previewBankReconciliation,
  saveBankReconciliation,
  capitalizeAsset,
  configureAsset,
  createRecurringJournal,
  createCashTransaction,
  createExpense,
  createAccount,
  createJournal,
  createJournalDraft,
  createOpeningBalance,
  createReceivable,
  dashboard,
  forecastCashFlow,
  getCloseChecklist,
  getPosSettings,
  getPayablesAging,
  getReceivablesAging,
  getSettings,
  listAccounts,
  listAssets,
  listJournals,
  listUnpostedJournalDrafts,
  listOpenItems,
  listParties,
  listPeriods,
  postAssetDepreciation,
  postJournalDraft,
  reverseJournal,
  processDueRecurringJournals,
  listRecurringJournals,
  reopenPeriod,
  reviewCloseChecklistTask,
  recordReceivableFollowUp,
  report,
  revalueForeignCurrency,
  saveFxRate,
  settleOpenItem,
  listTaxWithholdings,
  setWithholdingCertificate,
  simulateFinancialScenario,
  updateAccount,
  updateRecurringJournal,
  updateSettings
} from '../controllers/accounting-controller.js';
import { createVatInputInvoice, getVatReturn, listVatInputInvoices, voidVatInputInvoice } from '../controllers/vat-return-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.get('/pos-settings', authenticate, getPosSettings);
router.use(authenticate, authorize('admin'));
router.get('/dashboard', validateQuery(requestSchemas.accountingRange), dashboard);
router.get('/fx-rates', validateQuery(requestSchemas.accountingFxRateList), listFxRates);
router.put('/fx-rates', validate(requestSchemas.accountingFxRateCreate), saveFxRate);
router.post('/fx-revaluations', validate(requestSchemas.accountingFxRevaluation), revalueForeignCurrency);
router.get('/bank-reconciliations', listBankReconciliations);
router.post('/bank-reconciliations/preview', validate(requestSchemas.accountingBankReconciliation), previewBankReconciliation);
router.post('/bank-reconciliations', validate(requestSchemas.accountingBankReconciliation), saveBankReconciliation);
router.get('/bank-reconciliations/:reconciliationId/lines', validate(requestSchemas.accountingBankReconciliationLinesParams, 'params'), listBankReconciliationLines);
router.post('/bank-reconciliations/:reconciliationId/lines/:lineId/match', validate(requestSchemas.accountingBankReconciliationLinesParams, 'params'), validate(requestSchemas.accountingBankReconciliationMatch), matchBankReconciliationLine);
router.get('/cash-flow/forecast', validateQuery(requestSchemas.accountingCashForecastQuery), forecastCashFlow);
router.get('/financial-scenarios', validateQuery(requestSchemas.accountingFinancialScenarioQuery), simulateFinancialScenario);
router.get('/accounts', listAccounts);
router.post('/accounts', validate(requestSchemas.accountingAccountCreate), createAccount);
router.patch('/accounts/:id', validateUuidParam, validate(requestSchemas.accountingAccountUpdate), updateAccount);
router.get('/journals', attachBranchScope, validateQuery(requestSchemas.accountingRange), listJournals);
router.post('/journals', attachBranchScope, validate(requestSchemas.accountingJournalCreate), createJournal);
router.post('/journals/:id/reverse', attachBranchScope, validateUuidParam, validate(requestSchemas.accountingJournalReverse), reverseJournal);
router.get('/journal-drafts', attachBranchScope, listUnpostedJournalDrafts);
router.post('/journal-drafts', attachBranchScope, validate(requestSchemas.accountingJournalCreate), createJournalDraft);
router.post('/journal-drafts/:id/post', attachBranchScope, validateUuidParam, postJournalDraft);
router.get('/recurring-journals', listRecurringJournals);
router.post('/recurring-journals', validate(requestSchemas.accountingRecurringJournalCreate), createRecurringJournal);
router.patch('/recurring-journals/:id', validateUuidParam, validate(requestSchemas.accountingRecurringJournalUpdate), updateRecurringJournal);
router.post('/recurring-journals/process-due', validate(requestSchemas.accountingRecurringJournalProcess), processDueRecurringJournals);
router.post('/opening-balances', attachBranchScope, validate(requestSchemas.accountingOpeningBalance), createOpeningBalance);
router.post('/cash-transactions', attachBranchScope, validate(requestSchemas.accountingCashTransaction), createCashTransaction);
router.post('/expenses', attachBranchScope, validate(requestSchemas.accountingExpense), createExpense);
router.get('/parties/:kind', validate(requestSchemas.accountingPartyKind, 'params'), listParties);
router.get('/open-items/:kind', validate(requestSchemas.accountingOpenItemKind, 'params'), listOpenItems);
router.get('/payables/aging', validateQuery(requestSchemas.accountingPayableAging), getPayablesAging);
router.get('/receivables/aging', validateQuery(requestSchemas.accountingReceivableAging), getReceivablesAging);
router.post('/open-items/:id/follow-ups', validateUuidParam, validate(requestSchemas.accountingReceivableFollowUp), recordReceivableFollowUp);
router.post('/receivables', validate(requestSchemas.accountingOpenItemCreate), createReceivable);
router.post('/open-items/:id/payments', validateUuidParam, validate(requestSchemas.accountingOpenItemPayment), settleOpenItem);
router.get('/tax-withholdings', validateQuery(requestSchemas.accountingTaxWithholdingList), listTaxWithholdings);
router.get('/vat/returns', validateQuery(requestSchemas.vatPeriodQuery), getVatReturn);
router.get('/vat/input-invoices', validateQuery(requestSchemas.vatPeriodQuery), listVatInputInvoices);
router.post('/vat/input-invoices', validate(requestSchemas.vatInputInvoiceCreate), createVatInputInvoice);
router.patch('/vat/input-invoices/:id/void', validateUuidParam, validate(requestSchemas.vatInputInvoiceVoid), voidVatInputInvoice);
router.patch('/tax-withholdings/:id/certificate', validateUuidParam, validate(requestSchemas.accountingTaxWithholdingCertificate), setWithholdingCertificate);
router.get('/assets', listAssets);
router.post('/assets/:id/acquisitions', validateUuidParam, validate(requestSchemas.accountingAssetAcquisition), capitalizeAsset);
router.put('/assets/:id/depreciation-schedule', validateUuidParam, validate(requestSchemas.accountingAssetSchedule), configureAsset);
router.post('/assets/:id/depreciations', validateUuidParam, validate(requestSchemas.accountingAssetDepreciation), postAssetDepreciation);
router.get('/settings', getSettings);
router.patch('/settings', validate(requestSchemas.accountingSettingsUpdate), updateSettings);
router.get('/periods', listPeriods);
router.get('/periods/close-checklists', validateQuery(requestSchemas.accountingCloseChecklistRange), getCloseChecklist);
router.post('/periods/close-checklists', validate(requestSchemas.accountingCloseChecklistRange), createCloseChecklist);
router.patch('/periods/close-checklists/:checklistId/tasks/:taskId/complete', validate(requestSchemas.accountingCloseTaskParams, 'params'), validate(requestSchemas.accountingCloseTaskComplete), completeCloseChecklistTask);
router.post('/periods/close-checklists/:checklistId/tasks/:taskId/review', validate(requestSchemas.accountingCloseTaskParams, 'params'), validate(requestSchemas.accountingCloseTaskReview), reviewCloseChecklistTask);
router.post('/periods/close', validate(requestSchemas.accountingPeriodClose), closePeriod);
router.post('/periods/:id/reopen', validateUuidParam, validate(requestSchemas.accountingPeriodReopen), reopenPeriod);
router.get('/reports/:type', validateQuery(requestSchemas.accountingRange), report);

export default router;
