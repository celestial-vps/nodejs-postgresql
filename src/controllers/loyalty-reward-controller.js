import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { loyaltyRewardService } from '../services/loyalty-reward-service.js';

export const listRewards = asyncHandler(async (request, response) => {
  const result = await loyaltyRewardService.listRewards({
    ...request.validatedQuery,
    availableOnly: request.user.role !== 'admin'
  });
  response.json(result);
});

export const createReward = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    await loyaltyRewardService.createReward(request.body, request.user.id)
  ));
});

export const updateReward = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await loyaltyRewardService.updateReward(request.params.id, request.body)
  ));
});

export const redeemReward = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await loyaltyRewardService.redeem({
    userId: request.user.id,
    rewardId: request.params.id,
    idempotencyKey: request.body.idempotencyKey
  })));
});

export const listMyRewardRedemptions = asyncHandler(async (request, response) => {
  response.json(await loyaltyRewardService.listMyRedemptions(request.user.id, request.validatedQuery));
});

export const listRewardRedemptions = asyncHandler(async (request, response) => {
  response.json(await loyaltyRewardService.listRedemptions(request.validatedQuery));
});

export const fulfillRewardRedemption = asyncHandler(async (request, response) => {
  response.json(successResponse(
    await loyaltyRewardService.fulfillRedemption(request.params.id, request.user.id)
  ));
});
