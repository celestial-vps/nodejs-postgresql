import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { accountingService } from './accounting-service.js';
import { getDateInTimeZone } from '../utils/time-zone.js';

const monthStart = (date) => `${date.slice(0, 7)}-01`;

export function createAssetDepreciationJob({
  service = accountingService,
  timezone = config.accountingDepreciation.timezone,
  cronExpression = config.accountingDepreciation.cron,
  clock = () => new Date(),
  log = logger
} = {}) {
  async function runForDate(date = getDateInTimeZone(clock(), timezone)) {
    const periodDate = monthStart(date);
    const result = await service.postScheduledDepreciations(periodDate);
    for (const failure of result.failures) {
      log.error({
        err: failure.error,
        equipmentId: failure.equipmentId,
        periodDate: failure.periodDate
      }, 'scheduled asset depreciation posting failed');
    }
    log.info({
      periodDate,
      posted: result.posted.length,
      skipped: result.skipped.length,
      failures: result.failures.length
    }, 'scheduled asset depreciation run completed');
    return result;
  }

  return {
    runForDate,
    start() {
      return schedule(cronExpression, () => {
        void runForDate().catch((error) => {
          log.error({ err: error }, 'scheduled asset depreciation run failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export function createConfiguredAssetDepreciationCron() {
  if (!config.accountingDepreciation.enabled) return null;
  return createAssetDepreciationJob().start();
}
