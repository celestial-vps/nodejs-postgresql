import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { loyaltyPointsService } from './loyalty-points-service.js';

export function createLoyaltyPointsExpirationJob({
  service = loyaltyPointsService,
  cronExpression = '0 2 * * *',
  timezone = 'Asia/Jakarta',
  log = logger
} = {}) {
  async function run() {
    const result = await service.expirePoints();
    log.info(result, 'loyalty points expiration completed');
    return result;
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => {
          log.error({ err: error }, 'loyalty points expiration failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

