import * as productService from '../services/product-service.js';
import { productDto } from '../dto/product-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { productImageSearchService } from '../services/product-image-search-service.js';
import { getOrLoadPublicProductList } from '../services/product-list-cache.js';

export const list = asyncHandler(async (request, response) => {
  const isAdmin = request.user?.role === 'admin';
  const includeInventoryDetails = Boolean(request.user);
  const query = request.validatedQuery;
  const formatResult = async () => {
    const result = await productService.listProducts(query, isAdmin);
    return {
    ...result,
    data: result.data.map((product) => productDto(product, {
      includeCostPrice: isAdmin,
      includeInventoryDetails
    }))
    };
  };
  const publicCacheable = !request.user && !query.warehouseId && query.page <= 10 && query.limit <= 100;
  if (publicCacheable) {
    const result = await getOrLoadPublicProductList(query, formatResult);
    response.set('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=15');
    response.vary('Authorization');
    return response.json(result);
  }
  response.json(await formatResult());
});

export const lookup = asyncHandler(async (request, response) => {
  const isAdmin = request.user?.role === 'admin';
  response.json(successResponse(productDto(
    await productService.lookupProductByCode(request.validatedQuery.code),
    { includeCostPrice: isAdmin, includeInventoryDetails: Boolean(request.user) }
  )));
});

export const listDataQuality = asyncHandler(async (request, response) => {
  response.json(successResponse(await productService.listProductDataQuality(request.validatedQuery)));
});

export const searchByImage = asyncHandler(async (request, response) => {
  response.json(successResponse(await productImageSearchService.search({ image: request.file, isAdmin: request.user?.role === 'admin' })));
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
    productDto(await productService.updateProduct(request.params.id, request.body, request.user.id), { includeCostPrice: true })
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
    productDto(await productService.updateProduct(request.params.id, { active: false }, request.user.id), { includeCostPrice: true })
  ));
});

export const uploadImage = asyncHandler(async (request, response) => {
  response.json(successResponse(
    productDto(await productService.replaceProductImage(request.params.id, request.file, request.user.id), { includeCostPrice: true })
  ));
});
