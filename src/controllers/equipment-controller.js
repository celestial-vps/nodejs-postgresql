import { equipmentService } from '../services/equipment-service.js';
import { equipmentDto } from '../dto/equipment-dto.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listEquipment = asyncHandler(async (request, response, next) => {
  try {
    const result = await equipmentService.list(request.body, request.branchIds);
    response.json({ ...result, data: result.data.map(equipmentDto) });
  } catch (error) {
    next(error);
  }
});

export const createEquipment = asyncHandler(async (request, response, next) => {
  try {
    response.status(201).json(successResponse(equipmentDto(
      await equipmentService.create(request.body, request.branchIds)
    )));
  } catch (error) {
    next(error);
  }
});

export const updateEquipment = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(equipmentDto(
      await equipmentService.update(request.params.id, request.body, request.branchIds)
    )));
  } catch (error) {
    next(error);
  }
});

export const deactivateEquipment = asyncHandler(async (request, response, next) => {
  try {
    response.json(successResponse(equipmentDto(
      await equipmentService.deactivate(request.params.id, request.branchIds)
    )));
  } catch (error) {
    next(error);
  }
});
