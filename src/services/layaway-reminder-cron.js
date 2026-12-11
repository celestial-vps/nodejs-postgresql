import { randomUUID } from 'node:crypto';
import { schedule } from 'node-cron';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { logger } from '../config/logger.js';

export function createLayawayReminderCron({ db = sequelize, log = logger } = {}) {
  async function run() {
    const notified = await db.transaction(async (transaction) => {
      const due = await db.query(`SELECT s.id AS "scheduleId",s.layaway_id AS "layawayId",s.due_on AS "dueOn",
          (s.amount-s.paid_amount) AS "remaining",l.customer_id AS "customerId",c.user_id AS "customerUserId",c.salesman_id AS "salesmanId"
        FROM pos_layaway_schedules s JOIN pos_layaways l ON l.id=s.layaway_id
        JOIN customers c ON c.id=l.customer_id
        WHERE s.status<>'paid' AND s.reminder_notified_at IS NULL AND l.status='active'
          AND s.due_on BETWEEN current_date AND current_date+1
        ORDER BY s.due_on,s.id LIMIT 200 FOR UPDATE OF s SKIP LOCKED`, { type: QueryTypes.SELECT, transaction });
      let count = 0;
      for (const item of due) {
        const amount = Number(item.remaining).toLocaleString('id-ID', { style: 'currency', currency: 'IDR' });
        const recipients = [...new Set([item.customerUserId, item.salesmanId].filter(Boolean))];
        for (const userId of recipients) {
          await db.query(`INSERT INTO user_notifications (id,user_id,category,title,body,data)
            VALUES (:id,:userId,'payment',:title,:body,CAST(:data AS jsonb))`, {
            replacements: {
              id: randomUUID(), userId,
              title: 'Jadwal pembayaran pesanan',
              body: `Angsuran ${amount} untuk pesanan ${item.layawayId} jatuh tempo ${item.dueOn}.`,
              data: JSON.stringify({ kind: 'layaway_installment_due', layawayId: item.layawayId, scheduleId: item.scheduleId, dueOn: item.dueOn })
            }, transaction
          });
        }
        await db.query('UPDATE pos_layaway_schedules SET reminder_notified_at=now() WHERE id=:id', {
          replacements: { id: item.scheduleId }, transaction
        });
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
