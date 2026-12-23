import { Op } from 'sequelize';
import { AccountingOpenItem, Customer, AccountingReceivableFollowUp, UserNotification } from '../config/models.js';
import { randomUUID } from 'node:crypto';
/**
 * Sequelize model code of receivable-reminder-cron.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ReceivableReminderCronDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { AccountingReceivableFollowUp, UserNotification };
  runAccountingReceivableFollowUpFindAll(followUpModel, now, transaction) {
    return followUpModel.findAll({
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
  }
  runUserNotificationCreate(notificationModel, customer, item, followUp, transaction) {
    return notificationModel.create({
          id: randomUUID(),
          userId: customer.salesmanId,
          category: 'accounting',
          title: 'Tindak lanjut piutang jatuh tempo',
          body: `Hubungi ${customer.name} terkait tagihan ${item.reference}.`,
          data: { openItemId: item.id, followUpId: followUp.id }
        }, { transaction });
  }
}
