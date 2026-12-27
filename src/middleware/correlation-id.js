import { CORRELATION_HEADER, normalizeCorrelationId, runWithCorrelationId } from '../utils/request-context.js';

/**
 * Gives every request a correlation id: the caller's `X-Correlation-ID` (or `X-Request-ID`) when well formed,
 * otherwise a new UUID. The id is echoed in the response header, used as the pino-http request id (and so by the
 * audit trail), and kept in async context so every log line and queued Kafka event carries it.
 */
export function correlationIdMiddleware() {
  return (request, response, next) => {
    const correlationId = normalizeCorrelationId(request.headers[CORRELATION_HEADER] ?? request.headers['x-request-id']);
    request.correlationId = correlationId;
    response.setHeader('X-Correlation-ID', correlationId);
    runWithCorrelationId(correlationId, next);
  };
}
