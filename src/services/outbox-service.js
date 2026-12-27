import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { OUTBOX_EVENT_TOPICS } from '../config/kafka.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';

const sales = new SaleRepository();

export function startOutboxPublisher(producer, { maxAttempts = config.OUTBOX_MAX_ATTEMPTS } = {}) {
  let running = false;
  const publishBatch = async () => {
    if (running) return;
    running = true;
    try {
      const events = await sales.claimOutboxEvents();
      for (const event of events) {
        const topic = OUTBOX_EVENT_TOPICS[event.eventType];
        if (!topic) {
          // Retrying cannot fix an unrouted type; park it so it does not block or loop.
          const error = new Error(`No Kafka topic for outbox event type "${event.eventType}"`);
          await sales.markOutboxDead(event.id, error);
          logger.error({ err: error, eventId: event.id }, 'outbox event marked dead');
          continue;
        }
        try {
          // The correlation id travels as a header so the message body (and its schema) stays unchanged.
          const { correlationId, ...payload } = event.payload ?? {};
          await producer.send({
            topic,
            messages: [{
              key: event.aggregateId,
              value: JSON.stringify({ eventId: event.id, ...payload }),
              ...(correlationId ? { headers: { 'x-correlation-id': String(correlationId) } } : {})
            }]
          });
          await sales.markOutboxPublished(event.id);
        } catch (error) {
          // `attempts` was already incremented when the event was claimed.
          if (event.attempts >= maxAttempts) {
            await sales.markOutboxDead(event.id, error);
            logger.error({ err: error, eventId: event.id, attempts: event.attempts }, 'outbox event marked dead');
            void operationsMonitoringService.reportJobFailure(error, 'payment-outbox-dead');
          } else {
            await sales.rescheduleOutbox(event.id, event.attempts, error);
            logger.error({ err: error, eventId: event.id, attempts: event.attempts }, 'outbox publish failed');
            void operationsMonitoringService.reportJobFailure(error, 'payment-outbox-publish');
          }
        }
      }
    } catch (error) {
      logger.error({ err: error }, 'outbox polling failed');
      void operationsMonitoringService.reportJobFailure(error, 'payment-outbox-poll');
    } finally {
      running = false;
    }
  };

  const timer = setInterval(publishBatch, config.OUTBOX_POLL_INTERVAL_MS);
  timer.unref();
  void publishBatch();
  return () => clearInterval(timer);
}
