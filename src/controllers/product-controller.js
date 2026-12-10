import * as productService from '../services/product-service.js';
import { productDto } from '../dto/product-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const list = asyncHandler(async (request, response) => {
  const isAdmin = request.user?.role === 'admin';
  const includeInventoryDetails = Boolean(request.user);
  const result = await productService.listProducts(request.validatedQuery, isAdmin);
  response.json({
    ...result,
    data: result.data.map((product) => productDto(product, {
      includeCostPrice: isAdmin,
      includeInventoryDetails
    }))
  });
});

export const listDataQuality = asyncHandler(async (request, response) => {
  response.json(successResponse(await productService.listProductDataQuality(request.validatedQuery)));
});

export const get = asyncHandler(async (request, response) => {
  const isAdmin = request.user?.role === 'admin';
  const includeInventoryDetails = Boolean(request.user);
  response.json(successResponse(
    productDto(
      await productService.getProduct(request.params.id, isAdmin),
      { includeCostPrice: isAdmin, includeInventoryDetails }
    )
  ));
});

export const listBarcodeAliases = asyncHandler(async (request, response) => {
  const aliases = await productService.listProductBarcodeAliases(request.params.id);
  response.json(successResponse(aliases.map((alias) => alias.get({ plain: true }))));
});

export const createBarcodeAlias = asyncHandler(async (request, response) => {
  const alias = await productService.createProductBarcodeAlias(
    request.params.id,
    request.body,
    request.user.id
  );
  response.status(201).json(successResponse(alias.get({ plain: true })));
});

export const deactivateBarcodeAlias = asyncHandler(async (request, response) => {
  await productService.deactivateProductBarcodeAlias(request.params.id, request.params.aliasId);
  response.status(204).end();
});

export const create = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(
    productDto(await productService.createProduct(request.body, request.user.id), { includeCostPrice: true })
  ));
});

export const previewImport = asyncHandler(async (request, response) => {
  response.json(successResponse(await productService.previewProductImport(request.body.skus)));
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
