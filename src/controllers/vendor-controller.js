import { vendorService } from '../services/vendor-service.js';
import { supplierPortalService } from '../services/supplier-portal-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listVendors = asyncHandler(async (request, response, next) => {
  try {
    response.json(await vendorService.list(request.body));
  } catch (error) {
    next(error);
  }
});

export const createVendor = asyncHandler(async (request, response, next) => {
  try {
    response.status(201).json(successResponse(await vendorService.create(request.body)));
  } catch (error) {
    next(error);
  }
});

export const updateVendor = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(await vendorService.update(request.params.id, request.body)));
  } catch (error) {
    next(error);
  }
});

export const deactivateVendor = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(await vendorService.deactivate(request.params.id)));
  } catch (error) {
    next(error);
  }
});

export const linkVendorPortalAccount = asyncHandler(async (request, response) => {
  const vendor = await supplierPortalService.linkAccount(request.params.id, request.body.userId);
  response.json(successResponse(vendor));
});
