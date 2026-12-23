import { Op, Transaction, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Customer, PosLayaway, PosLayawaySchedule, UserNotification } from '../config/models.js';
import { fromJsonText } from './model-rows.js';

/**
 * Data access of layaway-reminder-cron.js. Methods are named after the cron/service function that uses them.
 */
export class LayawayReminderRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Unpaid installments of active layaways due today or tomorrow that were not reminded yet (at most 200).
   * The schedule rows are locked with SKIP LOCKED so two cron instances never remind the same installment.
   */
  async run(params = {}, transaction = undefined) {
    const rows = await PosLayawaySchedule.findAll({
      attributes: [['id', 'scheduleId'], 'layawayId', 'dueOn', 'amount', 'paidAmount',
        [col('layaway.customer_id'), 'customerId'], [col('layaway->customer.user_id'), 'customerUserId'],
        [col('layaway->customer.salesman_id'), 'salesmanId']],
      include: [{
        model: PosLayaway, as: 'layaway', attributes: [], required: true, where: { status: 'active' },
        include: [{ model: Customer, as: 'customer', attributes: [], required: true }]
      }],
      where: {
        status: { [Op.ne]: 'paid' },
        reminderNotifiedAt: null,
        dueOn: { [Op.between]: [fn('date', fn('now')), literal('CURRENT_DATE + 1')] }
      },
      order: [['dueOn', 'ASC'], ['id', 'ASC']],
      limit: 200,
      lock: { level: Transaction.LOCK.UPDATE, of: PosLayawaySchedule },
      skipLocked: true,
      raw: true,
      transaction
    });
    return rows.map(({ amount, paidAmount, ...row }) => ({ ...row, remaining: (Number(amount) - Number(paidAmount)).toFixed(2) }));
  }
  statementInsertUserNotifications(params = {}, transaction = undefined) {
    return UserNotification.create({
      id: params.id, userId: params.userId, category: 'payment', title: params.title, body: params.body,
      data: fromJsonText(params.data)
    }, { transaction });
  }
  statementUpdatePosLayawaySchedules(params = {}, transaction = undefined) {
    return PosLayawaySchedule.update({ reminderNotifiedAt: fn('now') }, { where: { id: params.id }, transaction });
  }
}
