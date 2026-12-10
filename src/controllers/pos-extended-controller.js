import { createSale } from '../services/sale-service.js';
import { createPosExtendedService } from '../services/pos-extended-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { giftCardService } from '../services/gift-card-service.js';

const pos = createPosExtendedService({ saleCreator: createSale });

export const getCurrentShift = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.getCurrentShift(request.user.id)));
});

export const listShiftNotes = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.listShiftNotes({
    shiftId: request.params.id,
    userId: request.user.id,
    requester: { ...request.user, branchIds: request.branchIds },
    branchIds: request.branchIds
  })));
});

export const createShiftNote = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.createShiftNote({
    shiftId: request.params.id,
    userId: request.user.id,
    requester: { ...request.user, branchIds: request.branchIds },
    branchIds: request.branchIds,
    note: request.body.note
  })));
});

export const openShift = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.openShift({
    userId: request.user.id,
    ...request.body
  })));
});

export const closeShift = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.closeShift({
    id: request.params.id,
    userId: request.user.id,
    requester: { ...request.user, branchIds: request.branchIds },
    ...request.body
  })));
});

export const listShifts = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.listShifts(request.validatedQuery, request.branchIds)));
});

export const listPromotions = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.listPromotions({
    activeOnly: request.query.activeOnly === 'true'
  })));
});

export const listActivePromotions = asyncHandler(async (_request, response) => {
  response.json(successResponse(await pos.listPromotions({ activeOnly: true })));
});

export const createPromotion = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.createPromotion(request.body, request.user.id)));
});

export const issueGiftCard = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await giftCardService.issue({
    ...request.body,
    createdBy: request.user.id
  })));
});

export const lookupGiftCard = asyncHandler(async (request, response) => {
  response.json(successResponse(await giftCardService.lookup(request.body.code)));
});

export const listGiftCards = asyncHandler(async (request, response) => {
  response.json(successResponse(await giftCardService.list(request.validatedQuery)));
});

export const getGiftCardHistory = asyncHandler(async (request, response) => {
  response.json(successResponse(await giftCardService.getHistory(request.params.id)));
});

export const getBusinessPolicy = asyncHandler(async (_request, response) => {
  response.json(successResponse(await pos.getBusinessPolicy()));
});

export const updateBusinessPolicy = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.updateBusinessPolicy(request.body, request.user.id)));
});

export const listPriceRules = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.listPriceRules(request.validatedQuery)));
});

export const quoteCurrentPrices = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.quoteCurrentPrices({
    ...request.body,
    requester: request.user
  })));
});

export const simulatePriceChange = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.simulatePriceChange(request.body)));
});

export const createPriceRule = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.createPriceRule(request.body, request.user.id)));
});

export const archivePriceRule = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.archivePriceRule(request.params.id)));
});

export const enqueueOfflineSale = asyncHandler(async (request, response) => {
  const entry = await pos.enqueueOfflineSale({
    userId: request.user.id,
    ...request.body
  });
  response.status(201).json(successResponse(entry));
});

export const listOfflineSubmissions = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.listOfflineSubmissions({
    userId: request.user.id,
    requester: request.user,
    ...request.validatedQuery
  })));
});

export const syncOfflineSubmission = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.syncOfflineSubmission({
    id: request.params.id,
    userId: request.user.id,
    requester: request.user
  })));
});

export const importSettlementCsv = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.importSettlementCsv({
    sourceName: request.body.sourceName,
    csv: request.body.csv,
    actorId: request.user.id
  })));
});

export const syncXenditSettlements = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await pos.syncXenditSettlements({
    ...request.body,
    actorId: request.user.id
  })));
});

export const listSettlementImports = asyncHandler(async (_request, response) => {
  response.json(successResponse(await pos.listSettlementImports()));
});

export const getAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.getAnalytics(request.validatedQuery)));
});

export const getProfitabilityAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await pos.getProfitabilityAnalytics(request.validatedQuery)));
});
