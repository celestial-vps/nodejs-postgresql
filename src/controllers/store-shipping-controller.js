import { storeShippingService } from '../services/store-shipping-service.js';
import { channelAdapterService } from '../services/channel-adapter-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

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
  const [existing] = await sequelize.query(`SELECT id FROM fulfillment_shipments WHERE id=:id AND status='shipped' AND carrier_provider IS NULL`, { replacements: { id: request.body.localShipmentId } });
  if (!existing.length) throw new AppError(404, 'FULFILLMENT_SHIPMENT_NOT_FOUND', 'Shipment fulfillment lokal belum ada atau sudah terhubung dengan provider');
  const result = await channelAdapterService.courier.createShipment(request.body);
  const [updated] = await sequelize.query(`UPDATE fulfillment_shipments SET carrier_provider='biteship',provider_shipment_id=:providerId,
    provider_tracking_id=:trackingId,carrier=:carrier,tracking_number=COALESCE(NULLIF(:trackingNumber,''),tracking_number),updated_at=now()
    WHERE id=:id AND carrier_provider IS NULL RETURNING id`, {
    replacements: { id: request.body.localShipmentId, providerId: result.shipmentId, trackingId: result.trackingId,
      trackingNumber: result.trackingNumber ?? '', carrier: result.courier?.company ?? 'Biteship' }
  });
  if (!updated.length) throw new AppError(409, 'FULFILLMENT_SHIPMENT_ALREADY_CONNECTED', 'Shipment lokal telah dihubungkan ke provider lain');
  response.status(201).json(successResponse({ ...result, localShipmentId: request.body.localShipmentId }));
});
export const trackCarrierShipment = asyncHandler(async (request, response) => {
  response.json(successResponse(await channelAdapterService.courier.trackShipment({ trackingId: request.params.trackingId })));
});
export const cancelCarrierShipment = asyncHandler(async (request, response) => {
  const result = await channelAdapterService.courier.cancelShipment({ shipmentId: request.params.shipmentId });
  await sequelize.query(`UPDATE fulfillment_shipments SET status='cancelled',updated_at=now()
    WHERE carrier_provider='biteship' AND provider_shipment_id=:providerId AND status='shipped'`, { replacements: { providerId: request.params.shipmentId } });
  response.json(successResponse(result));
});
