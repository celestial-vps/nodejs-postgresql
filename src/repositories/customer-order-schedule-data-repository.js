import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { Customer, CustomerOrderSchedule, CustomerOrderDraft, Sale, SaleItem, UserNotification } from '../config/models.js';
/**
 * Sequelize model code of customer-order-schedule-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CustomerOrderScheduleDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Customer, CustomerOrderSchedule, CustomerOrderDraft, Sale, SaleItem, UserNotification };
  findCustomerCustomerFindOne(customerModel, userId) {
    return customerModel.findOne({ where: { userId, active: true } });
  }
  listMineCustomerOrderScheduleFindAll(scheduleModel, customer) {
    return scheduleModel.findAll({
        where: { customerId: customer.id },
        order: [['active', 'DESC'], ['nextRunAt', 'ASC'], ['id', 'ASC']]
      });
  }
  listMyDraftsCustomerOrderDraftFindAll(draftModel, customer) {
    return draftModel.findAll({
        where: { customerId: customer.id },
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
  }
  markDraftReviewedCustomerOrderDraftFindOne(draftModel, draftId, customer) {
    return draftModel.findOne({
        where: { id: draftId, customerId: customer.id }
      });
  }
  createFromSaleSaleFindOne(saleModel, saleId, customer, saleItemModel) {
    return saleModel.findOne({
        where: { id: saleId, customerId: customer.id, status: 'done' },
        include: [{ model: saleItemModel, as: 'items' }]
      });
  }
  createFromSaleCustomerOrderScheduleCreate(scheduleModel, customer, name, frequency, intervalCount, anchorDay, items, nextRunAt) {
    return scheduleModel.create({
        id: randomUUID(),
        customerId: customer.id,
        name: name.trim(),
        frequency,
        intervalCount,
        anchorDay,
        items,
        active: true,
        nextRunAt
      });
  }
  setActiveCustomerOrderScheduleFindOne(scheduleModel, scheduleId, customer) {
    return scheduleModel.findOne({
        where: { id: scheduleId, customerId: customer.id }
      });
  }
  notifyDueSchedulesCustomerOrderScheduleFindAll(scheduleModel, now, transaction) {
    return scheduleModel.findAll({
          where: { active: true, nextRunAt: { [Op.lte]: now } },
          order: [['nextRunAt', 'ASC'], ['id', 'ASC']],
          limit: 100,
          transaction,
          lock: transaction.LOCK.UPDATE,
          skipLocked: true
        });
  }
  notifyDueSchedulesCustomerFindByPk(customerModel, schedule, transaction) {
    return customerModel.findByPk(schedule.customerId, { transaction });
  }
  notifyDueSchedulesCustomerOrderDraftCreate(draftModel, schedule, transaction) {
    return draftModel.create({
            id: randomUUID(),
            scheduleId: schedule.id,
            customerId: schedule.customerId,
            scheduledFor: schedule.nextRunAt,
            items: schedule.items,
            status: 'pending'
          }, { transaction });
  }
  notifyDueSchedulesUserNotificationCreate(notificationModel, customer, schedule, draft, transaction) {
    return notificationModel.create({
              id: randomUUID(),
              userId: customer.userId,
              category: 'order',
              title: 'Jadwal pesanan berulang',
              body: `Draft pesanan "${schedule.name}" siap ditinjau. Periksa stok dan harga sebelum checkout.`,
              data: { orderScheduleId: schedule.id, orderDraftId: draft.id, action: 'review_recurring_order' }
            }, { transaction });
  }
}
