import { crmCampaignService } from '../services/crm-campaign-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listCrmCampaigns = asyncHandler(async (_request, response) => response.json(successResponse(await crmCampaignService.list())));
export const previewCrmAudience = asyncHandler(async (request, response) => response.json(successResponse(await crmCampaignService.previewAudience(request.body))));
export const createCrmCampaign = asyncHandler(async (request, response) => response.status(201).json(successResponse(await crmCampaignService.create(request.body, request.user.id))));
export const getCrmCampaignAudience = asyncHandler(async (request, response) => response.json(successResponse(await crmCampaignService.audience(request.params.id))));
export const activateCrmCampaign = asyncHandler(async (request, response) => response.json(successResponse(await crmCampaignService.activate(request.params.id, request.user.id))));
