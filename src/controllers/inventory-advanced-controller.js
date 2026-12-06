import { inventoryAdvancedService } from '../services/inventory-advanced-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const lookupInventoryScanCode = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.lookupScanCode(request.validatedQuery)));
});

export const listMyPosReservations = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.listMyPosReservations(
    request.user.id,
    request.validatedQuery.warehouseId
  )));
});

export const createPosReservation = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryAdvancedService.createPosReservation(
    request.body,
    request.user.id
  )));
});

export const listInventoryTransferOrders = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.listTransferOrders(request.validatedQuery)));
});

export const createInventoryTransferOrder = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryAdvancedService.createTransferOrder(
    request.body,
    request.user.id
  )));
});

export const approveInventoryTransferOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.decideTransferOrder(
    request.params.id,
    request.user.id,
    'approved',
    request.body.decisionNote
  )));
});

export const rejectInventoryTransferOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.decideTransferOrder(
    request.params.id,
    request.user.id,
    'rejected',
    request.body.decisionNote
  )));
});

export const dispatchInventoryTransferOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.dispatchTransferOrder(
    request.params.id,
    request.user.id
  )));
});

export const receiveInventoryTransferOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryAdvancedService.receiveTransferOrder(
    request.params.id,
    request.user.id
  )));
});
