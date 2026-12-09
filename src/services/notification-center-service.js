import { Op } from 'sequelize';
import { UserNotification } from '../config/models.js';
import { AppError } from '../utils/errors.js';

export function createNotificationCenterService({ notificationModel = UserNotification, clock = () => new Date() } = {}) {
  return {
    async listMine(userId, { page = 1, limit = 20, unreadOnly = false } = {}) {
      const where = { userId, ...(unreadOnly ? { readAt: null } : {}) };
      const [result, unreadCount] = await Promise.all([
        notificationModel.findAndCountAll({
          where,
          order: [['createdAt', 'DESC'], ['id', 'DESC']],
          limit,
          offset: (page - 1) * limit
        }),
        notificationModel.count({ where: { userId, readAt: null } })
      ]);
      return {
        data: result.rows,
        unreadCount,
        pagination: { page, limit, total: result.count }
      };
    },

    async markRead(userId, notificationId) {
      const notification = await notificationModel.findOne({ where: { id: notificationId, userId } });
      if (!notification) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notifikasi tidak ditemukan');
      if (!notification.readAt) await notification.update({ readAt: clock() });
      return notification;
    },

    async markAllRead(userId) {
      const [updated] = await notificationModel.update(
        { readAt: clock() },
        { where: { userId, readAt: { [Op.is]: null } } }
      );
      return { updated };
    }
  };
}

export const notificationCenterService = createNotificationCenterService();
