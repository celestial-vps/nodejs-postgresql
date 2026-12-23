import { AppError } from '../utils/errors.js';
import { NotificationCenterDataRepository } from '../repositories/notification-center-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new NotificationCenterDataRepository();

export function createNotificationCenterService({ notificationModel = NotificationCenterDataRepository.models.UserNotification, clock = () => new Date() } = {}) {
  return {
    async listMine(userId, { page = 1, limit = 20, unreadOnly = false } = {}) {
      const where = { userId, ...(unreadOnly ? { readAt: null } : {}) };
      const [result, unreadCount] = await Promise.all([
        dataRepository.listMineUserNotificationFindAndCountAll(notificationModel, where, limit, page),
        dataRepository.listMineUserNotificationCount(notificationModel, userId)
      ]);
      return {
        data: result.rows,
        unreadCount,
        pagination: { page, limit, total: result.count }
      };
    },

    async markRead(userId, notificationId) {
      const notification = await dataRepository.markReadUserNotificationFindOne(notificationModel, notificationId, userId);
      if (!notification) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notifikasi tidak ditemukan');
      if (!notification.readAt) await records.update(notification, { readAt: clock() });
      return notification;
    },

    async markAllRead(userId) {
      const [updated] = await dataRepository.markAllReadUserNotificationUpdate(notificationModel, clock, userId);
      return { updated };
    }
  };
}

export const notificationCenterService = createNotificationCenterService();
