import { customerOrderScheduleService } from '../services/customer-order-schedule-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listMyOrderSchedules = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerOrderScheduleService.listMine(request.user.id)));
});

export const listMyOrderDrafts = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerOrderScheduleService.listMyDrafts(request.user.id)));
});

export const markMyOrderDraftReviewed = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerOrderScheduleService.markDraftReviewed(
    request.user.id,
    request.params.id
  )));
});

export const createMyOrderSchedule = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await customerOrderScheduleService.createFromSale(
    request.user.id,
    request.body
  )));
});

export const setMyOrderScheduleActive = asyncHandler(async (request, response) => {
  response.json(successResponse(await customerOrderScheduleService.setActive(
    request.user.id,
    request.params.id,
    request.body.active
  )));
});
