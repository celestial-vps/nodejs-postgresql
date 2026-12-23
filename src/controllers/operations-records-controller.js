import { competitorPriceService } from '../services/competitor-price-service.js';
import { equipmentCalibrationService } from '../services/equipment-calibration-service.js';
import { salesQuotationService } from '../services/sales-quotation-service.js';
import { supplierDeliveryAppointmentService } from '../services/supplier-delivery-appointment-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
const send = (handler, status = 200) => asyncHandler(async (request, response) => {
  response.status(status).json(successResponse(await handler(request)));
});
const branchesOf = (request) => request.branchIds ?? [];

export const competitorPrices = {
  list: send((request) => competitorPriceService.list(request.validatedQuery)),
  create: send((request) => competitorPriceService.create(request.body, request.user.id), 201),
  update: send((request) => competitorPriceService.update(request.params.id, request.body)),
  remove: send((request) => competitorPriceService.remove(request.params.id))
};
export const salesQuotations = {
  list: send((request) => salesQuotationService.list(request.validatedQuery)),
  create: send((request) => salesQuotationService.create(request.body, request.user.id), 201),
  update: send((request) => salesQuotationService.update(request.params.id, request.body)),
  changeStatus: send((request) => salesQuotationService.changeStatus(request.params.id, request.body.status)),
  remove: send((request) => salesQuotationService.remove(request.params.id))
};
export const deliveryAppointments = {
  list: send((request) => supplierDeliveryAppointmentService.list(request.validatedQuery, request.user, branchesOf(request))),
  schedule: send((request) => supplierDeliveryAppointmentService.schedule(request.body, request.user.id, branchesOf(request)), 201),
  changeStatus: send((request) => supplierDeliveryAppointmentService.changeStatus(request.params.id, request.body, branchesOf(request)))
};
export const equipmentCalibrations = {
  list: send((request) => equipmentCalibrationService.list(request.validatedQuery, request.user, branchesOf(request))),
  create: send((request) => equipmentCalibrationService.create(request.body, request.user, branchesOf(request)), 201),
  update: send((request) => equipmentCalibrationService.update(request.params.id, request.body, request.user, branchesOf(request))),
  remove: send((request) => equipmentCalibrationService.remove(request.params.id, request.user, branchesOf(request)))
};
