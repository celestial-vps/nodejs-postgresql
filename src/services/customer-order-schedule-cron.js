import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { customerOrderScheduleService } from './customer-order-schedule-service.js';

export function createCustomerOrderScheduleJob({
  service = customerOrderScheduleService,
  cronExpression = '0 2 * * *',
  timezone = 'Asia/Jakarta',
  log = logger
} = {}) {
  async function run() {
    const result = await service.notifyDueSchedules();
    log.info(result, 'customer order schedules processed');
    return result;
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => {
          log.error({ err: error }, 'customer order schedule job failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export const startCustomerOrderScheduleCron = () => createCustomerOrderScheduleJob().start();
