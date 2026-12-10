import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { schedule } from 'node-cron';
import { sequelize } from '../config/database.js';
import { logger } from '../config/logger.js';
import { StoreBranchTask, UserNotification } from '../config/models.js';

export function createStoreTaskReminderCron({
  db = sequelize,
  taskModel = StoreBranchTask,
  notificationModel = UserNotification,
  clock = () => new Date(),
  log = logger,
  cronExpression = '0 8 * * *',
  timezone = 'Asia/Jakarta'
} = {}) {
  async function run() {
    const now = clock();
    const notified = await db.transaction(async (transaction) => {
      const dueTasks = await taskModel.findAll({
        where: {
          status: { [Op.in]: ['open', 'in_progress'] },
          assignedTo: { [Op.not]: null },
          dueAt: { [Op.lte]: new Date(now.getTime() + 24 * 60 * 60 * 1000) },
          [Op.or]: [
            { lastReminderAt: null },
            { lastReminderAt: { [Op.lte]: new Date(now.getTime() - 24 * 60 * 60 * 1000) } }
          ]
        },
        order: [['dueAt', 'ASC']],
        limit: 500,
        transaction,
        lock: { level: transaction.LOCK.UPDATE, of: taskModel },
        skipLocked: true
      });
      for (const task of dueTasks) {
        const overdue = new Date(task.dueAt) < now;
        await notificationModel.create({
          id: randomUUID(),
          userId: task.assignedTo,
          category: 'operations',
          title: overdue ? 'Tugas cabang terlambat' : 'Pengingat tugas cabang',
          body: overdue
            ? `Tugas "${task.title}" sudah melewati tenggat.`
            : `Tugas "${task.title}" akan jatuh tempo dalam 24 jam.`,
          data: { taskId: task.id, warehouseId: task.warehouseId, dueAt: task.dueAt }
        }, { transaction });
        await task.update({ lastReminderAt: now }, { transaction });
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
