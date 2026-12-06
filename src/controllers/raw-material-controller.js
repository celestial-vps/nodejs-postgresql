import { rawMaterialService } from '../services/raw-material-service.js';
import { rawMaterialDto } from '../dto/raw-material-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listRawMaterials = asyncHandler(async (request, response, next) => {
  try {
    const result = await rawMaterialService.list(request.body);
    response.json({ ...result, data: result.data.map(rawMaterialDto) });
  } catch (error) {
    next(error);
  }
});

export const createRawMaterial = asyncHandler(async (request, response, next) => {
  try {
    response.status(201).json(successResponse(rawMaterialDto(
      await rawMaterialService.create(request.body, request.user.id)
    )));
  } catch (error) {
    next(error);
  }
});

export const updateRawMaterial = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(rawMaterialDto(
      await rawMaterialService.update(request.params.id, request.body, request.user.id)
    )));
  } catch (error) {
    next(error);
  }
});

export const deactivateRawMaterial = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(rawMaterialDto(
      await rawMaterialService.deactivate(request.params.id)
    )));
  } catch (error) {
    next(error);
  }
});
