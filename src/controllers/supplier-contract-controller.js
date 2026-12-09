import { supplierContractService } from '../services/supplier-contract-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listSupplierContracts = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierContractService.list(request.validatedQuery)));
});

export const createSupplierContract = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await supplierContractService.create(
    request.body,
    request.user.id
  )));
});

export const setSupplierContractStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await supplierContractService.setStatus(
    request.params.id,
    request.body.status
  )));
});
