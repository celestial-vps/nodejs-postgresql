import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { DatabaseMaintenanceRepository } from '../repositories/database-maintenance-repository.js';

const PARTITION_MONTHS_AHEAD = 3;
const OUTBOX_DELETE_BATCH = 5000;
/** Upper bound per run so one night's cleanup cannot hold the database for long; the rest goes the next night. */
const OUTBOX_MAX_BATCHES = 200;

/**
 * Daily database housekeeping:
 *  - creates the audit_logs partitions for the current and next three months (migration 194);
 *  - warns when rows reached audit_logs_default, which means a month was missing and must be fixed by hand before
 *    that month's partition can be created;
 *  - deletes outbox events published more than OUTBOX_RETENTION_DAYS ago, in batches. Unpublished and dead events
 *    are kept: they are still to be delivered or to be investigated.
 */
export function createDatabaseMaintenanceJob({
  repository = new DatabaseMaintenanceRepository(),
  retentionDays = config.OUTBOX_RETENTION_DAYS,
  log = logger
} = {}) {
  async function run() {
    const partitionsCreated = await repository.ensureAuditLogPartitions(PARTITION_MONTHS_AHEAD);
    const defaultPartitionRows = await repository.countDefaultAuditLogRows();
    if (defaultPartitionRows > 0) {
      log.warn({ rows: defaultPartitionRows }, 'audit_logs_default holds rows; create the missing monthly partition and move them');
    }

    let outboxDeleted = 0;
    for (let batch = 0; batch < OUTBOX_MAX_BATCHES; batch += 1) {
      const deleted = await repository.deletePublishedOutboxBatch(retentionDays, OUTBOX_DELETE_BATCH);
      outboxDeleted += deleted;
      if (deleted < OUTBOX_DELETE_BATCH) break;
    }

    const result = { partitionsCreated, defaultPartitionRows, outboxDeleted };
    log.info(result, 'database maintenance completed');
    return result;
  }

  return {
    run,
    start() {
      // 02:40 WIB: after the 01:00 backups, before stores open.
      return schedule('40 2 * * *', () => {
        void run().catch((error) => log.error({ err: error }, 'database maintenance job failed'));
      }, { timezone: 'Asia/Jakarta', noOverlap: true });
    }
  };
}
