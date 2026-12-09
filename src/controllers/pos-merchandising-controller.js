import { posMerchandisingService } from '../services/pos-merchandising-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listBranchProducts = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listBranchProducts(
    request.user, request.params.branchId, request.validatedQuery.search
  )));
});

export const setProductStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.setProductStatus(
    request.params.branchId, request.params.productId, request.body, request.user
  )));
});

export const listStatusHistory = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listStatusHistory(
    request.user, request.params.branchId, request.params.productId
  )));
});

export const listQualityHolds = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listQualityHolds(
    request.user, request.validatedQuery.branchId
  )));
});

export const createQualityHold = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posMerchandisingService.createQualityHold(
    request.body, request.user
  )));
});

export const decideQualityHold = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.decideQualityHold(
    request.params.id, request.body, request.user
  )));
});

export const listDisplayStock = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listDisplayStock(
    request.user, request.validatedQuery.branchId
  )));
});

export const setDisplayStock = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.setDisplayStock(
    request.body, request.user
  )));
});

export const getMarkdownPolicy = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.getMarkdownPolicy(
    request.user, request.validatedQuery.branchId
  )));
});

export const setMarkdownPolicy = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.setMarkdownPolicy(
    request.body, request.user
  )));
});

export const listSubstitutes = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listSubstitutes(
    request.user, request.validatedQuery.branchId, request.validatedQuery.productId
  )));
});

export const createSubstitute = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posMerchandisingService.createSubstitute(
    request.body, request.user
  )));
});

export const deactivateSubstitute = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.deactivateSubstitute(
    request.params.id, request.user
  )));
});

export const listShelfLayouts = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listShelfLayouts(
    request.user, request.validatedQuery.branchId
  )));
});

export const createShelfLayout = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posMerchandisingService.saveShelfLayout(
    request.body, request.user
  )));
});

export const updateShelfLayout = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.saveShelfLayout(
    request.body, request.user, request.params.id
  )));
});

export const listShelfInspections = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.listShelfInspections(
    request.params.id, request.user
  )));
});

export const createShelfInspection = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posMerchandisingService.createShelfInspection(
    request.params.id, request.body, request.user
  )));
});

export const getReadiness = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.getReadiness(
    request.user, request.params.branchId, request.params.productId
  )));
});

export const setReadiness = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.setReadiness(
    request.body, request.user
  )));
});

export const previewCatalog = asyncHandler(async (request, response) => {
  response.json(successResponse(await posMerchandisingService.previewCatalog(
    request.user, request.validatedQuery.branchId, request.validatedQuery.search
  )));
});
