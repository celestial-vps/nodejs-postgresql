import { Router } from 'express';
import { receiveXenditInvoice } from '../controllers/xendit-webhook-controller.js';
import { redisRateLimit } from '../middleware/rate-limit.js';
import { validate } from '../middleware/validate.js';
import { verifyXenditCallback } from '../middleware/xendit-webhook-auth.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { receiveBiteshipWebhook } from '../controllers/courier-webhook-controller.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { timingSafeEqual } from 'node:crypto';
import { asyncHandler } from '../utils/async-handler.js';

const router = Router();

router.post('/biteship', redisRateLimit({ keyPrefix: 'rate:webhook:biteship', limit: 300, windowSeconds: 60 }), asyncHandler(async (request, _response, next) => {
  if (!request.body || !Object.keys(request.body).length) return next();
  const expected = Buffer.from(config.courier.webhookSecret ?? '');
  const received = Buffer.from(request.get('x-biteship-webhook-secret') ?? '');
  if (!expected.length || expected.length !== received.length || !timingSafeEqual(expected, received)) {
    throw new AppError(401, 'INVALID_COURIER_WEBHOOK_SECRET', 'Kunci webhook kurir tidak valid');
  }
  return next();
}), receiveBiteshipWebhook);

router.post(
  '/xendit/invoice',
  redisRateLimit({ keyPrefix: 'rate:webhook:xendit', limit: 300, windowSeconds: 60 }),
  verifyXenditCallback,
  validate(requestSchemas.xenditInvoiceWebhook),
  receiveXenditInvoice
);

export default router;
