import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { PAYMENT_TOPIC } from '../config/kafka.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';

const sales = new SaleRepository();

export function startOutboxPublisher(producer) {
  let running = false;
  const publishBatch = async () => {
    if (running) return;
    running = true;
    try {
      const events = await sales.claimOutboxEvents();
      for (const event of events) {
        try {
          await producer.send({
            topic: PAYMENT_TOPIC,
            messages: [{
              key: event.aggregateId,
              value: JSON.stringify({ eventId: event.id, ...event.payload })
            }]
          });
          await sales.markOutboxPublished(event.id);
        } catch (error) {
          await sales.rescheduleOutbox(event.id, event.attempts);
          logger.error({ err: error, eventId: event.id }, 'outbox publish failed');
          void operationsMonitoringService.reportJobFailure(error, 'payment-outbox-publish');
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
