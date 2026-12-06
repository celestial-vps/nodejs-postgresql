import { Router } from 'express';
import { receiveXenditInvoice } from '../controllers/xendit-webhook-controller.js';
import { redisRateLimit } from '../middleware/rate-limit.js';
import { validate } from '../middleware/validate.js';
import { verifyXenditCallback } from '../middleware/xendit-webhook-auth.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.post(
  '/xendit/invoice',
  redisRateLimit({ keyPrefix: 'rate:webhook:xendit', limit: 300, windowSeconds: 60 }),
  verifyXenditCallback,
  validate(requestSchemas.xenditInvoiceWebhook),
  receiveXenditInvoice
);

export default router;
