import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export function verifyXenditCallback(request, response, next) {
  const expected = config.xenditCallbackToken;
  const received = request.get('x-callback-token');
  if (!expected || !received) {
    return next(new AppError(401, 'INVALID_WEBHOOK_TOKEN', 'Webhook authentication failed'));
  }

  const expectedBytes = Buffer.from(expected);
  const receivedBytes = Buffer.from(received);
  if (expectedBytes.length !== receivedBytes.length || !timingSafeEqual(expectedBytes, receivedBytes)) {
    return next(new AppError(401, 'INVALID_WEBHOOK_TOKEN', 'Webhook authentication failed'));
  }
  return next();
}
