import { salesmanService } from '../services/salesman-service.js';
import { salesmanDto } from '../dto/salesman-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const createSalesman = asyncHandler(async (request, response, next) => {
  try {
    const user = await salesmanService.create(request.body, request.user);
    response.status(201).json(successResponse(salesmanDto(user)));
  } catch (error) {
    next(error);
  }
});

export const listSalesmen = asyncHandler(async (request, response, next) => {
  try {
    const result = await salesmanService.list(request.body);
    response.json({
      ...result,
      data: result.data.map(salesmanDto)
    });
  } catch (error) {
    next(error);
  }
});

export const updateSalesman = asyncHandler(async (request, response, next) => {
  try {
    const user = await salesmanService.update(request.params.id, request.body, request.user);
    response.json(successResponse(salesmanDto(user)));
  } catch (error) {
    next(error);
  }
});

export const deactivateSalesman = asyncHandler(async (request, response, next) => {
  try {
    const user = await salesmanService.deactivate(request.params.id, request.user);
    response.json(successResponse(salesmanDto(user)));
  } catch (error) {
    next(error);
  }
});

export const uploadSalesmanImage = asyncHandler(async (request, response) => {
  response.json(successResponse(salesmanDto(
    await salesmanService.replaceImage(request.params.id, request.file)
  )));
});

export const removeSalesmanImage = asyncHandler(async (request, response) => {
  response.json(successResponse(salesmanDto(
    await salesmanService.removeImage(request.params.id)
  )));
});
