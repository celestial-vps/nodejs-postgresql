import { Op } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { StoreBranchTask, UserNotification } from '../config/models.js';
/**
 * Sequelize model code of store-task-reminder-cron.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class StoreTaskReminderCronDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { StoreBranchTask, UserNotification };
  runStoreBranchTaskFindAll(taskModel, now, transaction) {
    return taskModel.findAll({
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
  }
  runUserNotificationCreate(notificationModel, task, overdue, transaction) {
    return notificationModel.create({
          id: randomUUID(),
          userId: task.assignedTo,
          category: 'operations',
          title: overdue ? 'Tugas cabang terlambat' : 'Pengingat tugas cabang',
          body: overdue
            ? `Tugas "${task.title}" sudah melewati tenggat.`
            : `Tugas "${task.title}" akan jatuh tempo dalam 24 jam.`,
          data: { taskId: task.id, warehouseId: task.warehouseId, dueAt: task.dueAt }
        }, { transaction });
  }
}
