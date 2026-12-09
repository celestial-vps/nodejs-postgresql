import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { accountingRecurringJournalService } from './accounting-recurring-journal-service.js';
import { getDateInTimeZone } from '../utils/time-zone.js';

export function createAccountingRecurringJournalJob({
  service = accountingRecurringJournalService,
  timezone = config.accountingRecurringJournals.timezone,
  cronExpression = config.accountingRecurringJournals.cron,
  clock = () => new Date(),
  log = logger
} = {}) {
  async function runForDate(date = getDateInTimeZone(clock(), timezone)) {
    const result = await service.processDue(date);
    for (const failure of result.failures) {
      log.error(failure, 'scheduled recurring accounting journal posting failed');
    }
    log.info({
      asOf: date,
      posted: result.posted.length,
      skipped: result.skipped.length,
      failures: result.failures.length
    }, 'recurring accounting journal run completed');
    return result;
  }

  return {
    runForDate,
    start() {
      return schedule(cronExpression, () => {
        void runForDate().catch((error) => {
          log.error({ err: error }, 'recurring accounting journal run failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export function createConfiguredAccountingRecurringJournalCron() {
  if (!config.accountingRecurringJournals.enabled) return null;
  return createAccountingRecurringJournalJob().start();
}
