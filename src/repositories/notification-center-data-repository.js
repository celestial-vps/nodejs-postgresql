import { Op } from 'sequelize';
import { UserNotification } from '../config/models.js';
/**
 * Sequelize model code of notification-center-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class NotificationCenterDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { UserNotification };
  listMineUserNotificationFindAndCountAll(notificationModel, where, limit, page) {
    return notificationModel.findAndCountAll({
          where,
          order: [['createdAt', 'DESC'], ['id', 'DESC']],
          limit,
          offset: (page - 1) * limit
        });
  }
  listMineUserNotificationCount(notificationModel, userId) {
    return notificationModel.count({ where: { userId, readAt: null } });
  }
  markReadUserNotificationFindOne(notificationModel, notificationId, userId) {
    return notificationModel.findOne({ where: { id: notificationId, userId } });
  }
  markAllReadUserNotificationUpdate(notificationModel, clock, userId) {
    return notificationModel.update(
        { readAt: clock() },
        { where: { userId, readAt: { [Op.is]: null } } }
      );
  }
}
