import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { marketplaceOperationsService } from '../services/marketplace-operations-service.js';

export const listMappings = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.listMappings(req.validatedQuery))));
export const saveMapping = asyncHandler(async (req, res) => res.status(201).json(successResponse(await marketplaceOperationsService.saveMapping(req.body))));
export const publishMarketplaceListing = asyncHandler(async (req, res) => res.status(201).json(successResponse(await marketplaceOperationsService.publishListing(req.body))));
export const importMarketplacePayoutCsv = asyncHandler(async (req, res) => {
  const csv = typeof req.body === 'string' ? req.body : req.body?.csv;
  res.status(201).json(successResponse(await marketplaceOperationsService.importPayoutCsv({ ...req.validatedQuery, csv, sourceName: req.get('x-file-name') ?? 'marketplace-payout.csv', actorId: req.user.id })));
});
export const listMarketplacePayoutRows = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.listPayoutRows(req.validatedQuery))));
export const syncStock = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.syncStock(req.body))));
export const syncPrice = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.syncPrice(req.body))));
export const previewMarketplaceCsv = asyncHandler(async (req, res) => {
  const csv = typeof req.body === 'string' ? req.body : req.body?.csv;
  res.json(successResponse(await marketplaceOperationsService.previewCsv({ ...req.validatedQuery, csv })));
});
export const importMarketplaceCsv = asyncHandler(async (req, res) => {
  const csv = typeof req.body === 'string' ? req.body : req.body?.csv;
  res.status(201).json(successResponse(await marketplaceOperationsService.importCsv({ ...req.validatedQuery, csv })));
});
export const listMarketplaceOrders = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.listOrders(req.validatedQuery))));
export const listMarketplaceSyncJobs = asyncHandler(async (_req, res) => res.json(successResponse(await marketplaceOperationsService.listSyncJobs())));
export const saveMarketplaceSyncJob = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.setSyncJob(req.body))));
export const runMarketplaceOrderSync = asyncHandler(async (req, res) => res.json(successResponse(await marketplaceOperationsService.pullOrders(req.body))));
