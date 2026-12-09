import { globalSearchService } from '../services/global-search-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const search = asyncHandler(async (request, response) => {
  response.json(successResponse(await globalSearchService.search(request.validatedQuery.q)));
});
