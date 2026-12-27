import pino from 'pino';
import { config } from './env.js';
import { getCorrelationId } from '../utils/request-context.js';
export const logger = pino({
  level: config.LOG_LEVEL,
  // Every log line written while handling a request or Kafka message carries its correlation id.
  mixin() {
    const correlationId = getCorrelationId();
    return correlationId ? { correlationId } : {};
  },
  redact: [
    'req.headers.authorization',
    'req.headers.x-callback-token',
    'req.url',
    'password',
    'token',
    'refreshToken'
  ]
});
