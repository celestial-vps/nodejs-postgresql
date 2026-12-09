import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { schedule } from 'node-cron';
import { sequelize } from '../config/database.js';
import {
  AccountingOpenItem,
  AccountingReceivableFollowUp,
  Customer,
  UserNotification
} from '../config/models.js';
import { logger } from '../config/logger.js';

export function createReceivableReminderCron({
  db = sequelize,
  followUpModel = AccountingReceivableFollowUp,
  notificationModel = UserNotification,
  clock = () => new Date(),
  log = logger,
  cronExpression = '0 8 * * *',
  timezone = 'Asia/Jakarta'
} = {}) {
  async function run() {
    const now = clock();
    const notified = await db.transaction(async (transaction) => {
      const dueFollowUps = await followUpModel.findAll({
        where: {
          nextFollowUpAt: { [Op.lte]: now },
          reminderNotifiedAt: null
        },
        include: [{
          model: AccountingOpenItem,
          as: 'openItem',
          required: true,
          where: { kind: 'receivable', status: { [Op.in]: ['open', 'partial'] } },
          include: [{
            model: Customer,
            as: 'customer',
            required: true,
            attributes: ['id', 'name', 'salesmanId']
          }]
        }],
        transaction,
        lock: { level: transaction.LOCK.UPDATE, of: followUpModel },
        skipLocked: true
      });
      let delivered = 0;
      for (const followUp of dueFollowUps) {
        const item = followUp.openItem;
        const customer = item.customer;
        if (!customer.salesmanId) {
          log.warn({ customerId: customer.id, openItemId: item.id }, 'receivable reminder has no assigned salesperson');
          continue;
        }
        await notificationModel.create({
          id: randomUUID(),
          userId: customer.salesmanId,
          category: 'accounting',
          title: 'Tindak lanjut piutang jatuh tempo',
          body: `Hubungi ${customer.name} terkait tagihan ${item.reference}.`,
          data: { openItemId: item.id, followUpId: followUp.id }
        }, { transaction });
        await followUp.update({ reminderNotifiedAt: now }, { transaction });
        delivered += 1;
      }
      return delivered;
    });
    if (notified) log.info({ notified }, 'receivable follow-up reminders delivered');
    return { notified };
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => {
          log.error({ err: error }, 'receivable follow-up reminder job failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export const createConfiguredReceivableReminderCron = () =>
  createReceivableReminderCron().start();
