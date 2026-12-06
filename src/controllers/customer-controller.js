import { customerService } from '../services/customer-service.js';
import { customerDto } from '../dto/customer-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listCustomers = asyncHandler(async (request, response, next) => {
  try {
    const result = await customerService.list(request.body, request.user);
    response.json({
      ...result,
      data: result.data.map(customerDto)
    });
  } catch (error) {
    next(error);
  }
});

export const createCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.create(request.body);
    response.status(201).json(successResponse(customerDto(customer)));
  } catch (error) {
    next(error);
  }
});

export const updateCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.update(request.params.id, request.body);
    response.json(successResponse(customerDto(customer)));
  } catch (error) {
    next(error);
  }
});

export const deactivateCustomer = asyncHandler(async (request, response, next) => {
  try {
    const customer = await customerService.deactivate(request.params.id);
    response.json(successResponse(customerDto(customer)));
  } catch (error) {
    next(error);
  }
});

export const uploadCustomerImage = asyncHandler(async (request, response) => {
  response.json(successResponse(customerDto(
    await customerService.replaceImage(request.params.id, request.file)
  )));
});

export const removeCustomerImage = asyncHandler(async (request, response) => {
  response.json(successResponse(customerDto(
    await customerService.removeImage(request.params.id)
  )));
});
