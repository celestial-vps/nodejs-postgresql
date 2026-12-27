import { setTimeout as sleep } from 'node:timers/promises';
import { normalizeCorrelationId, runWithCorrelationId } from '../utils/request-context.js';
import { kafkaMessagesTotal } from '../config/metrics.js';

/** Marks an error as not worth retrying (e.g. a malformed message); it goes straight to the dead letter topic. */
export class NonRetryableMessageError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'NonRetryableMessageError';
  }
}

/**
 * Wraps a Kafka message handler with bounded retries and a dead letter topic (DLT), so one bad message cannot
 * block its partition forever.
 *
 * - The handler is retried up to `maxAttempts` times with exponential backoff (`baseDelayMs`, ×2 each time).
 *   Retries happen in process, so keep the total short; the handler must be idempotent.
 * - A `NonRetryableMessageError` skips the retries.
 * - After the last failure the original message is copied to `deadLetterTopic` (same key, value and headers, plus
 *   `x-dlt-*` headers describing the failure) and `handle` resolves, so the caller can commit the offset.
 * - If writing to the DLT fails, `handle` rejects: the offset is not committed and Kafka redelivers the message,
 *   so nothing is lost.
 *
 * @param {object} options
 * @param {{ send: (record: object) => Promise<unknown> }} options.producer
 * @param {string} options.deadLetterTopic
 * @param {number} [options.maxAttempts]
 * @param {number} [options.baseDelayMs]
 * @param {{ warn: Function, error: Function }} options.logger
 * @param {(error: Error, job: string) => unknown} [options.reportFailure]
 * @param {(ms: number) => Promise<unknown>} [options.delay] injectable for tests
 */
export function createDeadLetterHandler({
  producer,
  deadLetterTopic,
  maxAttempts = 3,
  baseDelayMs = 500,
  logger,
  reportFailure = () => undefined,
  delay = (ms) => sleep(ms)
}) {
  return function handle(record, work) {
    // Restore the producer's correlation id (Kafka headers arrive as Buffers) so logs link back to the request.
    const header = record.message.headers?.['x-correlation-id'];
    const correlationId = normalizeCorrelationId(header === undefined ? undefined : String(header));
    return runWithCorrelationId(correlationId, () => handleInContext(record, work));
  };

  async function handleInContext({ topic, partition, message }, work) {
    let lastError;
    let attempts = 0;
    for (attempts = 1; attempts <= maxAttempts; attempts += 1) {
      try {
        await work();
        kafkaMessagesTotal.inc({ topic, outcome: 'processed' });
        return { status: 'processed', attempts };
      } catch (error) {
        lastError = error;
        if (error instanceof NonRetryableMessageError) break;
        if (attempts < maxAttempts) {
          logger.warn({ err: error, topic, partition, offset: message.offset, attempts }, 'kafka message failed; retrying');
          await delay(baseDelayMs * 2 ** (attempts - 1));
        }
      }
    }
    attempts = Math.min(attempts, maxAttempts);
    await producer.send({
      topic: deadLetterTopic,
      messages: [{
        key: message.key,
        value: message.value,
        headers: {
          ...(message.headers ?? {}),
          'x-dlt-original-topic': topic,
          'x-dlt-original-partition': String(partition),
          'x-dlt-original-offset': String(message.offset),
          'x-dlt-attempts': String(attempts),
          'x-dlt-error': String(lastError?.message ?? lastError).slice(0, 1000),
          'x-dlt-failed-at': new Date().toISOString()
        }
      }]
    });
    logger.error({ err: lastError, topic, partition, offset: message.offset, attempts, deadLetterTopic },
      'kafka message moved to dead letter topic');
    void reportFailure(lastError, `${topic}-dead-letter`);
    kafkaMessagesTotal.inc({ topic, outcome: 'dead-lettered' });
    return { status: 'dead-lettered', attempts };
  }
}
