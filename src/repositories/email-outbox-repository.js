import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { EmailOutbox } from '../config/models.js';

export class EmailOutboxRepository {
  async claimBatch(limit = 10, leaseSeconds = 60) {
    return sequelize.transaction(async (transaction) => {
      const now = new Date();
      const messages = await EmailOutbox.findAll({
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
      for (const message of messages) {
        await message.update({
          status: 'sending',
          attempts: message.attempts + 1,
          leaseUntil
        }, { transaction });
      }
      return messages;
    });
  }

  markSent(id) {
    return EmailOutbox.update({
      status: 'sent',
      sentAt: new Date(),
      leaseUntil: null,
      lastError: null
    }, { where: { id, status: 'sending' } });
  }

  reschedule(id, attempts, lastError) {
    const delaySeconds = Math.min(60 * 60, 2 ** Math.min(attempts, 12));
    return EmailOutbox.update({
      status: 'pending',
      nextAttemptAt: new Date(Date.now() + delaySeconds * 1000),
      leaseUntil: null,
      lastError: String(lastError).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300)
    }, { where: { id, status: 'sending' } });
  }
}
