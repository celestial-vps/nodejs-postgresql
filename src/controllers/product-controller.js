import * as productService from '../services/product-service.js';
import { productDto } from '../dto/product-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const list = asyncHandler(async (request, response) => {
  const result = await productService.listProducts(request.validatedQuery, request.user.role === 'admin');
  response.json({
    ...result,
    data: result.data.map((product) => productDto(product, { includeCostPrice: request.user.role === 'admin' }))
  });
});

export const get = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(
      await productService.getProduct(request.params.id, request.user.role === 'admin'),
      { includeCostPrice: request.user.role === 'admin' }
    )
  ));
});

export const create = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    productDto(await productService.createProduct(request.body, request.user.id), { includeCostPrice: true })
  ));
});

export const update = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(await productService.updateProduct(request.params.id, request.body), { includeCostPrice: true })
  ));
});

export const changeStock = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(
      await productService.changeProductStock(request.params.id, request.body.adjustment, request.user.id),
      { includeCostPrice: true }
    )
  ));
});

export const deactivate = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(await productService.updateProduct(request.params.id, { active: false }), { includeCostPrice: true })
  ));
});

export const uploadImage = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(await productService.replaceProductImage(request.params.id, request.file), { includeCostPrice: true })
  ));
});
