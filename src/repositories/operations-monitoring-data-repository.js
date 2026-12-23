import { OutboxEvent, EmailOutbox, NotificationOutbox } from '../config/models.js';
/**
 * Sequelize model code of operations-monitoring-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class OperationsMonitoringDataRepository {
  static modelsDefaults = { OutboxEvent, EmailOutbox, NotificationOutbox };
  countQueuesOutboxEventCount(models) {
    return models.OutboxEvent.count({ where: { publishedAt: null } });
  }
  countQueuesEmailOutboxCount(models) {
    return models.EmailOutbox.count({ where: { status: ['pending', 'sending'] } });
  }
  countQueuesNotificationOutboxCount(models) {
    return models.NotificationOutbox.count({ where: { status: ['pending', 'sending'] } });
  }
}
