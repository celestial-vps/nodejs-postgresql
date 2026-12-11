import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { marketplaceOAuthService } from '../services/marketplace-oauth-service.js';

export const beginMarketplaceAuthorization = asyncHandler(async (request, response) => {
  const result = await marketplaceOAuthService.begin({ ...request.body, userId: request.user.id });
  response.json(successResponse(result));
});

export const completeMarketplaceAuthorization = asyncHandler(async (request, response) => {
  await marketplaceOAuthService.complete({ channel: request.params.channel, state: request.query.state, query: request.query });
  response.status(200).type('html').send('<!doctype html><html lang="id"><meta charset="utf-8"><title>Toko terhubung</title><body><main><h1>Toko berhasil dihubungkan</h1><p>Tutup halaman ini dan muat ulang halaman marketplace.</p></main></body></html>');
});

export const listMarketplaceConnections = asyncHandler(async (_request, response) => {
  response.json(successResponse(await marketplaceOAuthService.list()));
});

export const disconnectMarketplace = asyncHandler(async (request, response) => {
  response.json(successResponse(await marketplaceOAuthService.disconnect(request.params)));
});
