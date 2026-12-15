import { productionService } from '../services/production-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { mkdir, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const getProductionOptions = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.options()));
});

export const listProductionRuns = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.list()));
});

export const listProductionRecipes = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.listRecipes()));
});

export const createProductionRecipe = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await productionService.createRecipe(request.body, request.user.id)));
});

export const updateProductionRecipe = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.updateRecipe(request.params.id, request.body, request.user.id)));
});

export const attachProductionRecipeImage = asyncHandler(async (request, response) => {
  if (!request.file) throw new AppError(400, 'PRODUCTION_ATTACHMENT_REQUIRED', 'Pilih gambar instruksi atau produk terlebih dahulu');
  const extension = request.file.mimetype === 'image/png' ? '.png' : request.file.mimetype === 'image/webp' ? '.webp' : '.jpg';
  const directory = join(config.uploadsDir, 'production');
  const filename = `${randomUUID()}${extension}`;
  const destination = join(directory, filename);
  await mkdir(directory, { recursive: true });
  await rename(request.file.path, destination);
  try {
    const recipe = await productionService.addRecipeAttachment(request.params.id, `/uploads/production/${filename}`, request.user.id);
    response.status(201).json(successResponse(recipe));
  } catch (error) {
    await unlink(destination).catch(() => undefined);
    throw error;
  }
});

export const setProductionRecipeActive = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.setRecipeActive(request.params.id, request.body.active)));
});

export const decideProductionRecipeApproval = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.decideRecipeApproval(request.params.id, request.body, request.user.id)));
});

export const listProductionWorkOrders = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.listWorkOrders()));
});

export const getProductionMaterialRequirements = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.materialRequirements()));
});

export const traceProductionLot = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.traceLot(request.params.lotNumber)));
});

export const inspectProductionStage = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.inspectProductionStage(request.params.id, request.body, request.user.id)));
});

export const createProductionWorkOrder = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await productionService.createWorkOrder(request.body, request.user.id)));
});

export const startProductionWorkOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.startWorkOrder(request.params.id)));
});

export const cancelProductionWorkOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.cancelWorkOrder(request.params.id)));
});

export const completeProductionWorkOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.completeWorkOrder(request.params.id, request.body, request.user.id, request.branchIds)));
});

export const getProductionProductivitySummary = asyncHandler(async (_request, response) => {
  response.json(successResponse(await productionService.productivitySummary()));
});

export const createProductionRun = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await productionService.create(request.body, request.user.id, request.branchIds)));
});

export const decideProductionQuality = asyncHandler(async (request, response) => {
  response.json(successResponse(await productionService.decideQuality(request.params.id, request.body, request.user.id, request.branchIds)));
});
