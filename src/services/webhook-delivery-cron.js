import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { integrationService } from './integration-service.js';

export function createWebhookDeliveryCron({ service = integrationService, log = logger } = {}) {
  return {
    start() {
      return schedule('* * * * *', () => {
        void service.retryDueDeliveries().catch((error) => log.error({ err: error }, 'webhook delivery retry failed'));
      }, { timezone: 'Asia/Jakarta', noOverlap: true });
    }
  };
}
