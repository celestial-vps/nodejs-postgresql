import { courierWebhookService } from '../services/courier-webhook-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const receiveBiteshipWebhook = asyncHandler(async (request, response) => {
  const result = await courierWebhookService.receiveBiteship({
    payload: request.body,
    deliveryId: request.get('x-biteship-delivery-id')
  });
  response.status(200).json({ success: true, ...result });
});
