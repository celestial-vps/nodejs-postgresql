import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { StoreTaskReminderCronDataRepository } from '../repositories/store-task-reminder-cron-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new StoreTaskReminderCronDataRepository();

export function createStoreTaskReminderCron({
  db,
  taskModel = StoreTaskReminderCronDataRepository.models.StoreBranchTask,
  notificationModel = StoreTaskReminderCronDataRepository.models.UserNotification,
  clock = () => new Date(),
  log = logger,
  cronExpression = '0 8 * * *',
  timezone = 'Asia/Jakarta'
} = {}) {
  async function run() {
    const now = clock();
    const notified = await new TransactionManager(db).run(async (transaction) => {
      const dueTasks = await dataRepository.runStoreBranchTaskFindAll(taskModel, now, transaction);
      for (const task of dueTasks) {
        const overdue = new Date(task.dueAt) < now;
        await dataRepository.runUserNotificationCreate(notificationModel, task, overdue, transaction);
        await records.update(task, { lastReminderAt: now }, { transaction });
      }
      return dueTasks.length;
    });
    if (notified) log.info({ notified }, 'store task reminders delivered');
    return { notified };
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => log.error({ err: error }, 'store task reminder job failed'));
      }, { timezone, noOverlap: true });
    }
  };
}

export const createConfiguredStoreTaskReminderCron = () => createStoreTaskReminderCron().start();
