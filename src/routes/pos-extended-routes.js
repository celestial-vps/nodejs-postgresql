import { Router } from 'express';
import {
  closeShift,
  createShiftNote,
  archivePriceRule,
  createPromotion,
  createPriceRule,
  enqueueOfflineSale,
  getAnalytics,
  getProfitabilityAnalytics,
  getBusinessPolicy,
  getCurrentShift,
  listShiftNotes,
  getGiftCardHistory,
  importSettlementCsv,
  listActivePromotions,
  listOfflineSubmissions,
  listPriceRules,
  listPromotions,
  listSettlementImports,
  listGiftCards,
  listShifts,
  openShift,
  syncXenditSettlements,
  syncOfflineSubmission,
  simulatePriceChange,
  updateBusinessPolicy,
  quoteCurrentPrices,
  issueGiftCard,
  lookupGiftCard
} from '../controllers/pos-extended-controller.js';
import {
  changePaymentDisputeStatus,
  createPaymentDispute,
  listPaymentDisputes
} from '../controllers/payment-dispute-controller.js';
import {
  createCashFund,
  createCashHandoff,
  createPickupSlot,
  decideCashHandoff,
  importBankStatement,
  listBankStatementRows,
  listBankStatements,
  listCashFundTransactions,
  listCashFunds,
  listCashHandoffs,
  listPickupSlots,
  postCashFundTransaction
} from '../controllers/pos-operational-controls-controller.js';
import { posOperationalControlsSchemas as controlSchemas } from '../dto/pos-operational-controls-schemas.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';
import { assertUserCanAccessWarehouse } from '../services/branch-access-service.js';
import { asyncHandler } from '../utils/async-handler.js';

const router = Router();
router.use(authenticate);

router.get('/shifts/current', authorize('admin', 'cashier', 'kasir', 'salesman'), getCurrentShift);
router.get('/shifts/:id/notes', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validateUuidParam, listShiftNotes);
router.post('/shifts/:id/notes', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validateUuidParam, validate(schemas.posShiftNoteCreate), createShiftNote);
router.post('/shifts', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posShiftOpen), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.body.warehouseId);
  next();
}), openShift);
router.post('/shifts/:id/close', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validateUuidParam, validate(schemas.posShiftClose), closeShift);
router.get('/offline-queue', authorize('admin', 'cashier', 'kasir', 'salesman'), validateQuery(schemas.posListQuery), listOfflineSubmissions);
router.post('/offline-queue', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posOfflineSubmission), enqueueOfflineSale);
router.post('/offline-queue/:id/sync', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, syncOfflineSubmission);
router.get('/promotions/active', authorize('admin', 'cashier', 'kasir', 'salesman'), listActivePromotions);
router.post('/gift-cards/lookup', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posGiftCardLookup), lookupGiftCard);
router.get('/fulfillment/pickup-slots', authorize('admin', 'cashier', 'kasir', 'salesman', 'customer'), attachBranchScope, validateQuery(controlSchemas.pickupSlotList), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.validatedQuery.warehouseId);
  next();
}), listPickupSlots);
router.post('/cash-handoffs', authorize('admin', 'cashier', 'kasir', 'salesman'), attachBranchScope, validate(controlSchemas.cashHandoffCreate), createCashHandoff);

router.get('/cash-funds', authorize('admin'), attachBranchScope, listCashFunds);
router.post('/cash-funds', authorize('admin'), attachBranchScope, validate(controlSchemas.cashFundCreate), createCashFund);
router.post('/cash-funds/:id/transactions', authorize('admin'), attachBranchScope, validateUuidParam, validate(controlSchemas.cashFundTransaction), postCashFundTransaction);
router.get('/cash-funds/:id/transactions', authorize('admin'), attachBranchScope, validateUuidParam, validateQuery(controlSchemas.list), listCashFundTransactions);
router.get('/cash-handoffs', authorize('admin'), attachBranchScope, validateQuery(controlSchemas.handoffList), listCashHandoffs);
router.patch('/cash-handoffs/:id/decision', authorize('admin'), attachBranchScope, validateUuidParam, validate(controlSchemas.cashHandoffDecision), decideCashHandoff);
router.post('/bank-statements/import', authorize('admin'), validate(controlSchemas.bankStatementImport), importBankStatement);
router.get('/bank-statements', authorize('admin'), validateQuery(controlSchemas.list), listBankStatements);
router.get('/bank-statements/:id/rows', authorize('admin'), validateUuidParam, listBankStatementRows);
router.post('/fulfillment/pickup-slots', authorize('admin'), attachBranchScope, validate(controlSchemas.pickupSlotCreate), createPickupSlot);

router.get('/shifts', authorize('admin'), attachBranchScope, validateQuery(schemas.posListQuery), listShifts);
router.get('/promotions', authorize('admin'), listPromotions);
router.post('/promotions', authorize('admin'), validate(schemas.posPromotionCreate), createPromotion);
router.get('/gift-cards', authorize('admin'), validateQuery(schemas.posGiftCardList), listGiftCards);
router.post('/gift-cards', authorize('admin'), validate(schemas.posGiftCardCreate), issueGiftCard);
router.get('/gift-cards/:id', authorize('admin'), validateUuidParam, getGiftCardHistory);
router.get('/business-policy', authorize('admin', 'cashier', 'kasir', 'salesman'), getBusinessPolicy);
router.patch('/business-policy', authorize('admin'), validate(schemas.posBusinessPolicyUpdate), updateBusinessPolicy);
router.post('/price-rules/quote', authorize('admin', 'cashier', 'kasir', 'salesman'), validate(schemas.posPriceQuote), asyncHandler(async (request, _response, next) => {
  await assertUserCanAccessWarehouse(request.user, request.body.warehouseId);
  next();
}), quoteCurrentPrices);
router.get('/price-rules', authorize('admin'), validateQuery(schemas.posPriceRuleList), listPriceRules);
router.post('/price-rules/simulate', authorize('admin'), validate(schemas.posPriceSimulation), simulatePriceChange);
router.post('/price-rules', authorize('admin'), validate(schemas.posPriceRuleCreate), createPriceRule);
router.post('/price-rules/:id/archive', authorize('admin'), validateUuidParam, archivePriceRule);
router.post('/settlements/imports', authorize('admin'), validate(schemas.posSettlementCsvImport), importSettlementCsv);
router.post('/settlements/xendit-sync', authorize('admin'), validate(schemas.posXenditSettlementSync), syncXenditSettlements);
router.get('/settlements/imports', authorize('admin'), listSettlementImports);
router.get('/payment-disputes', authorize('admin'), validateQuery(schemas.posPaymentDisputeList), listPaymentDisputes);
router.post('/payment-disputes', authorize('admin'), validate(schemas.posPaymentDisputeCreate), createPaymentDispute);
router.patch('/payment-disputes/:id/status', authorize('admin'), validateUuidParam, validate(schemas.posPaymentDisputeStatus), changePaymentDisputeStatus);
router.get('/analytics', authorize('admin'), validateQuery(schemas.posAnalyticsQuery), getAnalytics);
router.get('/analytics/profitability', authorize('admin'), validateQuery(schemas.posAnalyticsQuery), getProfitabilityAnalytics);

export default router;
