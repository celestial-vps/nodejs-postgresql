import { Router } from 'express';
import {
  closePeriod,
  capitalizeAsset,
  configureAsset,
  createCashTransaction,
  createExpense,
  createAccount,
  createJournal,
  createOpeningBalance,
  createReceivable,
  dashboard,
  getPosSettings,
  getSettings,
  listAccounts,
  listAssets,
  listJournals,
  listOpenItems,
  listParties,
  listPeriods,
  postAssetDepreciation,
  report,
  settleOpenItem,
  updateAccount,
  updateSettings
} from '../controllers/accounting-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.get('/pos-settings', authenticate, getPosSettings);
router.use(authenticate, authorize('admin'));
router.get('/dashboard', validateQuery(requestSchemas.accountingRange), dashboard);
router.get('/accounts', listAccounts);
router.post('/accounts', validate(requestSchemas.accountingAccountCreate), createAccount);
router.patch('/accounts/:id', validateUuidParam, validate(requestSchemas.accountingAccountUpdate), updateAccount);
router.get('/journals', validateQuery(requestSchemas.accountingRange), listJournals);
router.post('/journals', validate(requestSchemas.accountingJournalCreate), createJournal);
router.post('/opening-balances', validate(requestSchemas.accountingOpeningBalance), createOpeningBalance);
router.post('/cash-transactions', validate(requestSchemas.accountingCashTransaction), createCashTransaction);
router.post('/expenses', validate(requestSchemas.accountingExpense), createExpense);
router.get('/parties/:kind', validate(requestSchemas.accountingPartyKind, 'params'), listParties);
router.get('/open-items/:kind', validate(requestSchemas.accountingOpenItemKind, 'params'), listOpenItems);
router.post('/receivables', validate(requestSchemas.accountingOpenItemCreate), createReceivable);
router.post('/open-items/:id/payments', validateUuidParam, validate(requestSchemas.accountingOpenItemPayment), settleOpenItem);
router.get('/assets', listAssets);
router.post('/assets/:id/acquisitions', validateUuidParam, validate(requestSchemas.accountingAssetAcquisition), capitalizeAsset);
router.put('/assets/:id/depreciation-schedule', validateUuidParam, validate(requestSchemas.accountingAssetSchedule), configureAsset);
router.post('/assets/:id/depreciations', validateUuidParam, validate(requestSchemas.accountingAssetDepreciation), postAssetDepreciation);
router.get('/settings', getSettings);
router.patch('/settings', validate(requestSchemas.accountingSettingsUpdate), updateSettings);
router.get('/periods', listPeriods);
router.post('/periods/close', validate(requestSchemas.accountingPeriodClose), closePeriod);
router.get('/reports/:type', validateQuery(requestSchemas.accountingRange), report);

export default router;
