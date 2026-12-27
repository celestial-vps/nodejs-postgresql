import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * Per-request (or per-Kafka-message) context that follows async calls, so logs written deep inside services
 * carry the correlation id without threading it through every function.
 */
const storage = new AsyncLocalStorage();

export const CORRELATION_HEADER = 'x-correlation-id';
// Accept caller ids only in a safe shape: they end up in logs, headers and Kafka messages.
const VALID_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/** A valid caller-supplied id, or a new UUID. */
export function normalizeCorrelationId(value) {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === 'string' && VALID_ID.test(candidate) ? candidate : randomUUID();
}

export function runWithCorrelationId(correlationId, work) {
  return storage.run({ correlationId }, work);
}

/** The correlation id of the current request or message, if any. */
export function getCorrelationId() {
  return storage.getStore()?.correlationId;
}
