import { customerEngagementService } from '../services/customer-engagement-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listWishlist = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.listWishlist(req.user.id))));
export const addWishlist = asyncHandler(async (req, res) => res.status(201).json(successResponse(await customerEngagementService.addWishlist(req.user.id, req.body.productId))));
export const removeWishlist = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.removeWishlist(req.user.id, req.params.productId))));
export const createWishlistShare = asyncHandler(async (req, res) => res.status(201).json(successResponse(await customerEngagementService.createWishlistShare(req.user.id))));
export const getSharedWishlist = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.getSharedWishlist(req.params.token))));
export const revokeWishlistShare = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.revokeWishlistShare(req.user.id, req.params.id))));
export const listStockSubscriptions = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.listStockSubscriptions(req.user.id))));
export const subscribeToStock = asyncHandler(async (req, res) => res.status(201).json(successResponse(await customerEngagementService.subscribeToStock(req.user.id, req.body.productId))));
export const cancelStockSubscription = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.cancelStockSubscription(req.user.id, req.params.productId))));
export const recommendations = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.recommendations(req.params.productId))));
export const addCompatibility = asyncHandler(async (req, res) => res.status(201).json(successResponse(await customerEngagementService.addCompatibility(req.user.id, req.body))));
export const listMySurveys = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.listMySurveys(req.user.id))));
export const submitSurvey = asyncHandler(async (req, res) => res.status(201).json(successResponse(await customerEngagementService.submitSurvey(req.user.id, req.body))));
export const listCompatibilities = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.listCompatibilities(req.validatedQuery.productId))));
export const removeCompatibility = asyncHandler(async (req, res) => res.json(successResponse(await customerEngagementService.removeCompatibility(req.params.id))));
