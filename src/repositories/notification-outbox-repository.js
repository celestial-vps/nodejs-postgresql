import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { NotificationOutbox } from '../config/models.js';

export class NotificationOutboxRepository {
  create(values, transaction) {
    return NotificationOutbox.create(values, { transaction });
  }

  async claimBatch(limit = 20, leaseSeconds = 60) {
    return sequelize.transaction(async (transaction) => {
      const now = new Date();
      const notifications = await NotificationOutbox.findAll({
        where: {
          [Op.or]: [
            { status: 'pending', nextAttemptAt: { [Op.lte]: now } },
            { status: 'sending', leaseUntil: { [Op.lte]: now } }
          ]
        },
        order: [['createdAt', 'ASC']],
        limit,
        transaction,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true
      });
      const leaseUntil = new Date(Date.now() + leaseSeconds * 1000);
      for (const notification of notifications) {
        await notification.update({
          status: 'sending',
          attempts: notification.attempts + 1,
          leaseUntil
        }, { transaction });
      }
      return notifications;
    });
  }

  markSent(id) {
    return NotificationOutbox.update({
      status: 'sent',
      sentAt: new Date(),
      leaseUntil: null,
      lastError: null
    }, { where: { id, status: 'sending' } });
  }

  reschedule(id, attempts, errorCode) {
    const delaySeconds = Math.min(60 * 60, 2 ** Math.min(attempts, 12));
    return NotificationOutbox.update({
      status: 'pending',
      nextAttemptAt: new Date(Date.now() + delaySeconds * 1000),
      leaseUntil: null,
      lastError: String(errorCode).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300)
    }, { where: { id, status: 'sending' } });
  }
}
