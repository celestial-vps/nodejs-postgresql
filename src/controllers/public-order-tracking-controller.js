import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { publicOrderTrackingService } from '../services/public-order-tracking-service.js';
import * as saleService from '../services/sale-service.js';

export const getPublicOrderStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await publicOrderTrackingService.getStatus(request.params.token)));
});

export const getPublicQueueEstimate = asyncHandler(async (request, response) => {
  response.json(successResponse(await publicOrderTrackingService.getQueueEstimate(request.params.branchId)));
});

export const createPublicOrderTrackingLink = asyncHandler(async (request, response) => {
  await saleService.getSale(request.params.id, request.user);
  const link = await publicOrderTrackingService.createLink({ saleId: request.params.id, createdBy: request.user.id });
  response.status(201).json(successResponse({ ...link, url: `${request.protocol}://${request.get('host')}/track/${link.token}` }));
});
