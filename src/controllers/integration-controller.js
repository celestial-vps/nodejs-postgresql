import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { integrationService } from '../services/integration-service.js';
import { integrationStatusService } from '../services/integration-status-service.js';
export const getIntegrationStatus = asyncHandler(async (_req, res) => res.json(successResponse(await integrationStatusService.getStatus())));

export const listApiKeys = asyncHandler(async (_req, res) => res.json(successResponse(await integrationService.listApiKeys())));
export const createApiKey = asyncHandler(async (req, res) => res.status(201).json(successResponse(await integrationService.createApiKey({ ...req.body, createdBy: req.user.id }))));
export const revokeApiKey = asyncHandler(async (req, res) => { await integrationService.revokeApiKey(req.params.id); res.json(successResponse({ revoked: true })); });
export const listWebhooks = asyncHandler(async (_req, res) => res.json(successResponse(await integrationService.listWebhooks())));
export const createWebhook = asyncHandler(async (req, res) => res.status(201).json(successResponse(await integrationService.createWebhook({ ...req.body, createdBy: req.user.id }))));
export const updateWebhook = asyncHandler(async (req, res) => { await integrationService.updateWebhook(req.params.id, req.body); res.json(successResponse({ updated: true })); });
export const listDeliveries = asyncHandler(async (req, res) => res.json(successResponse(await integrationService.listDeliveries(req.query.limit))));
export const retryDelivery = asyncHandler(async (req, res) => res.json(successResponse(await integrationService.retryDelivery(req.params.id))));
