import { createPaymentService } from '../services/payment-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

const webhookPaymentService = createPaymentService(null);

export const receiveXenditInvoice = asyncHandler(async (request, response) => {
  const result = await webhookPaymentService.processWebhook({
    saleId: request.body.external_id,
    status: request.body.status,
    paidAmount: request.body.paid_amount,
    currency: request.body.currency,
    reason: request.body.failure_code
  });
  response.status(200).json(successResponse({ received: true, saleId: result.saleId, status: result.status }));
});
