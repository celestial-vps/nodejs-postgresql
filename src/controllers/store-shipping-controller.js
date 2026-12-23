import { storeShippingService } from '../services/store-shipping-service.js';
import { channelAdapterService } from '../services/channel-adapter-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { FulfillmentShipmentRepository } from '../repositories/fulfillment-shipment-repository.js';
import { AppError } from '../utils/errors.js';

const CARRIER_PROVIDER = 'biteship';
const shipments = new FulfillmentShipmentRepository();

export const quoteShipping = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeShippingService.quote(request.body)));
});
export const listShippingZones = asyncHandler(async (_request, response) => {
  response.json(successResponse(await storeShippingService.listZones()));
});
export const createShippingZone = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await storeShippingService.saveZone(request.body)));
});
export const updateShippingZone = asyncHandler(async (request, response) => {
  response.json(successResponse(await storeShippingService.saveZone(request.body, request.params.id)));
});
export const quoteCarrierRates = asyncHandler(async (request, response) => {
  response.json(successResponse(await channelAdapterService.courier.quote(request.body)));
});
export const createCarrierShipment = asyncHandler(async (request, response) => {
  const localShipmentId = request.body.localShipmentId;
  if (!await shipments.isLinkable(localShipmentId)) {
    throw new AppError(404, 'FULFILLMENT_SHIPMENT_NOT_FOUND', 'Shipment fulfillment lokal belum ada atau sudah terhubung dengan provider');
  }
  const result = await channelAdapterService.courier.createShipment(request.body);
  const linked = await shipments.linkProvider(localShipmentId, {
    provider: CARRIER_PROVIDER, providerShipmentId: result.shipmentId, providerTrackingId: result.trackingId,
    carrier: result.courier?.company ?? 'Biteship', trackingNumber: result.trackingNumber
  });
  if (!linked) throw new AppError(409, 'FULFILLMENT_SHIPMENT_ALREADY_CONNECTED', 'Shipment lokal telah dihubungkan ke provider lain');
  response.status(201).json(successResponse({ ...result, localShipmentId }));
});
export const trackCarrierShipment = asyncHandler(async (request, response) => {
  response.json(successResponse(await channelAdapterService.courier.trackShipment({ trackingId: request.params.trackingId })));
});
export const cancelCarrierShipment = asyncHandler(async (request, response) => {
  const result = await channelAdapterService.courier.cancelShipment({ shipmentId: request.params.shipmentId });
  await shipments.cancelByProviderShipment(CARRIER_PROVIDER, request.params.shipmentId);
  response.json(successResponse(result));
});
