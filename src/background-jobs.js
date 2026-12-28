import { logger } from './config/logger.js';
import { createConfiguredEmailWorker } from './services/email-service.js';
import { createConfiguredNotificationWorker } from './services/notification-service.js';
import { createConfiguredDailyReportCron } from './services/daily-report-cron.js';
import { createConfiguredScheduledCustomReportCron } from './services/scheduled-custom-report-cron.js';
import { createConfiguredAssetDepreciationCron } from './services/asset-depreciation-cron.js';
import { createConfiguredAccountingRecurringJournalCron } from './services/accounting-recurring-journal-cron.js';
import { createConfiguredInventoryReservationMaintenanceCron } from './services/inventory-reservation-cron.js';
import { createConfiguredReceivableReminderCron } from './services/receivable-reminder-cron.js';
import { createLoyaltyPointsExpirationJob } from './services/loyalty-points-expiration-cron.js';
import { createCustomerOrderScheduleJob } from './services/customer-order-schedule-cron.js';
import { createConfiguredStoreTaskReminderCron } from './services/store-task-reminder-cron.js';
import { createMarketplaceSyncCron } from './services/marketplace-sync-cron.js';
import { createWebhookDeliveryCron } from './services/webhook-delivery-cron.js';
import { createLayawayReminderCron } from './services/layaway-reminder-cron.js';
import { databaseBackupService } from './services/database-backup-service.js';
import { createDatabaseMaintenanceJob } from './services/database-maintenance-cron.js';

/**
 * Scheduled and queue-draining jobs that need no HTTP or Socket.IO context: email and notification delivery,
 * reports, depreciation, recurring journals, reminders, marketplace sync, webhook delivery and database backups.
 *
 * They run in the API process by default (RUN_BACKGROUND_JOBS=true), or in `src/worker.js` so heavy jobs do not
 * share an event loop and DB pool with cashier requests. Queue-claiming jobs lock rows with SKIP LOCKED, so more
 * than one process may run them; cron-style jobs should run in exactly one process.
 *
 * Kafka consumers, the operations monitor (it reads this process's Kafka state) and the support SLA timer (it
 * emits Socket.IO events) stay in the API.
 *
 * @returns {() => Promise<void>} stops every started job; safe to call more than once
 */
export function startBackgroundJobs() {
  const stops = [];
  const track = (name, task) => { if (task) stops.push({ name, stop: () => task.stop() }); };
  try {
    const emailWorker = createConfiguredEmailWorker();
    if (emailWorker) { emailWorker.start(); track('email', emailWorker); }
    const notificationWorker = createConfiguredNotificationWorker();
    if (notificationWorker) { notificationWorker.start(); track('notification', notificationWorker); }
    track('daily-report', createConfiguredDailyReportCron());
    track('scheduled-custom-report', createConfiguredScheduledCustomReportCron());
    track('asset-depreciation', createConfiguredAssetDepreciationCron());
    track('accounting-recurring-journal', createConfiguredAccountingRecurringJournalCron());
    track('inventory-reservation-maintenance', createConfiguredInventoryReservationMaintenanceCron());
    track('receivable-reminder', createConfiguredReceivableReminderCron());
    track('loyalty-points-expiration', createLoyaltyPointsExpirationJob().start());
    track('customer-order-schedule', createCustomerOrderScheduleJob().start());
    track('store-task-reminder', createConfiguredStoreTaskReminderCron());
    track('marketplace-sync', createMarketplaceSyncCron().start());
    track('webhook-delivery', createWebhookDeliveryCron().start());
    track('layaway-reminder', createLayawayReminderCron().start());
    track('database-backup', databaseBackupService.start());
    track('database-maintenance', createDatabaseMaintenanceJob().start());
  } catch (error) {
    // Do not leave half the jobs running if one fails to start.
    void stopAll();
    throw error;
  }
  let stopped = false;
  async function stopAll() {
    if (stopped) return;
    stopped = true;
    // Reverse order: delivery workers started first are drained last.
    for (const { name, stop } of stops.reverse()) {
      try {
        await stop();
      } catch (error) {
        logger.error({ err: error, job: name }, 'background job failed to stop');
      }
    }
  }
  logger.info({ jobs: stops.map(({ name }) => name) }, 'background jobs started');
  return stopAll;
}
