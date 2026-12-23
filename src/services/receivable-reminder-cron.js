import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { ReceivableReminderCronDataRepository } from '../repositories/receivable-reminder-cron-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ReceivableReminderCronDataRepository();

export function createReceivableReminderCron({
  db,
  followUpModel = ReceivableReminderCronDataRepository.models.AccountingReceivableFollowUp,
  notificationModel = ReceivableReminderCronDataRepository.models.UserNotification,
  clock = () => new Date(),
  log = logger,
  cronExpression = '0 8 * * *',
  timezone = 'Asia/Jakarta'
} = {}) {
  async function run() {
    const now = clock();
    const notified = await new TransactionManager(db).run(async (transaction) => {
      const dueFollowUps = await dataRepository.runAccountingReceivableFollowUpFindAll(followUpModel, now, transaction);
      let delivered = 0;
      for (const followUp of dueFollowUps) {
        const item = followUp.openItem;
        const customer = item.customer;
        if (!customer.salesmanId) {
          log.warn({ customerId: customer.id, openItemId: item.id }, 'receivable reminder has no assigned salesperson');
          continue;
        }
        await dataRepository.runUserNotificationCreate(notificationModel, customer, item, followUp, transaction);
        await records.update(followUp, { reminderNotifiedAt: now }, { transaction });
        delivered += 1;
      }
      return delivered;
    });
    if (notified) log.info({ notified }, 'receivable follow-up reminders delivered');
    return { notified };
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => {
          log.error({ err: error }, 'receivable follow-up reminder job failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export const createConfiguredReceivableReminderCron = () =>
  createReceivableReminderCron().start();
