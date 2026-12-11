import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { marketplaceOperationsService } from './marketplace-operations-service.js';

export function createMarketplaceSyncCron({ service = marketplaceOperationsService, log = logger } = {}) {
  return {
    start() {
      return schedule('* * * * *', () => {
        void service.runDueSyncJobs().catch((error) => log.error({ err: error }, 'marketplace order sync cron failed'));
      }, { timezone: 'Asia/Jakarta', noOverlap: true });
    }
  };
}
