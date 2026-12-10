import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { posCashierDraftService } from '../services/pos-cashier-draft-service.js';
import { listUserBranchIds } from '../services/branch-access-service.js';

export const listCashierDrafts = asyncHandler(async (request, response) => {
  const branchIds = await listUserBranchIds(request.user);
  response.json(successResponse(await posCashierDraftService.list(request.user.id, branchIds)));
});

export const saveCashierDraft = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posCashierDraftService.save(request.user.id, request.body)));
});

export const deleteCashierDraft = asyncHandler(async (request, response) => {
  const branchIds = await listUserBranchIds(request.user);
  await posCashierDraftService.remove(request.user.id, request.params.id, branchIds);
  response.json(successResponse({ deleted: true }));
});
