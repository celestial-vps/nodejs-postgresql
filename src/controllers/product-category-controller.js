import { productCategoryService } from '../services/product-category-service.js';
import { productCategoryDto } from '../dto/product-category-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listProductCategories = asyncHandler(async (request, response) => {
  const result = await productCategoryService.list(request.validatedQuery);
  response.json({
    ...result,
    data: result.data.map(productCategoryDto),
    pagination: { ...result.pagination, pages: Math.ceil(result.pagination.total / result.pagination.limit) }
  });
});

export const createProductCategory = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    productCategoryDto(await productCategoryService.create(request.body))
  ));
});

export const updateProductCategory = asyncHandler(async (request, response) => {
  response.json(successResponse(productCategoryDto(
    await productCategoryService.update(request.params.id, request.body)
  )));
});

export const deactivateProductCategory = asyncHandler(async (request, response) => {
  await productCategoryService.deactivate(request.params.id);
  response.status(204).end();
});
