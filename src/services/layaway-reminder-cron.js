import { randomUUID } from 'node:crypto';
import { schedule } from 'node-cron';
import { logger } from '../config/logger.js';
import { LayawayReminderRepository } from '../repositories/layaway-reminder-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createLayawayReminderCron({ db, log = logger } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new LayawayReminderRepository(db);
  async function run() {
    const notified = await transactionManager.run(async (transaction) => {
      const due = await sqlRepository.run({}, transaction);
      let count = 0;
      for (const item of due) {
        const amount = Number(item.remaining).toLocaleString('id-ID', { style: 'currency', currency: 'IDR' });
        const recipients = [...new Set([item.customerUserId, item.salesmanId].filter(Boolean))];
        for (const userId of recipients) {
          await sqlRepository.statementInsertUserNotifications({
              id: randomUUID(), userId,
              title: 'Jadwal pembayaran pesanan',
              body: `Angsuran ${amount} untuk pesanan ${item.layawayId} jatuh tempo ${item.dueOn}.`,
              data: JSON.stringify({ kind: 'layaway_installment_due', layawayId: item.layawayId, scheduleId: item.scheduleId, dueOn: item.dueOn })
            }, transaction);
        }
        await sqlRepository.statementUpdatePosLayawaySchedules({ id: item.scheduleId }, transaction);
        count += recipients.length;
      }
      return count;
    });
    if (notified) log.info({ notified }, 'layaway installment reminders delivered');
    return { notified };
  }
  return {
    run,
    start() {
      return schedule('15 8 * * *', () => {
        void run().catch((error) => log.error({ err: error }, 'layaway reminder job failed'));
      }, { timezone: 'Asia/Jakarta', noOverlap: true });
    }
  };
}
