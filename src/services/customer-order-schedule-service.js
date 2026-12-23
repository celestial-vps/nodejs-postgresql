import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { CustomerOrderScheduleDataRepository } from '../repositories/customer-order-schedule-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new CustomerOrderScheduleDataRepository();

function advanceSchedule(dateValue, frequency, intervalCount, anchorDay) {
  const date = new Date(dateValue);
  if (frequency === 'weekly') {
    date.setUTCDate(date.getUTCDate() + 7 * intervalCount);
    return date;
  }
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + intervalCount);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(anchorDay, lastDay));
  return next;
}

function plain(row) {
  return row?.get ? row.get({ plain: true }) : row;
}

export function createCustomerOrderScheduleService({
  database,
  customerModel = CustomerOrderScheduleDataRepository.models.Customer,
  scheduleModel = CustomerOrderScheduleDataRepository.models.CustomerOrderSchedule,
  draftModel = CustomerOrderScheduleDataRepository.models.CustomerOrderDraft,
  saleModel = CustomerOrderScheduleDataRepository.models.Sale,
  saleItemModel = CustomerOrderScheduleDataRepository.models.SaleItem,
  notificationModel = CustomerOrderScheduleDataRepository.models.UserNotification,
  clock = () => new Date()
} = {}) {
  async function findCustomer(userId) {
    const customer = await dataRepository.findCustomerCustomerFindOne(customerModel, userId);
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async listMine(userId) {
      const customer = await findCustomer(userId);
      const schedules = await dataRepository.listMineCustomerOrderScheduleFindAll(scheduleModel, customer);
      return schedules.map(plain);
    },

    async listMyDrafts(userId) {
      const customer = await findCustomer(userId);
      const drafts = await dataRepository.listMyDraftsCustomerOrderDraftFindAll(draftModel, customer);
      return drafts.map(plain);
    },

    async markDraftReviewed(userId, draftId) {
      const customer = await findCustomer(userId);
      const draft = await dataRepository.markDraftReviewedCustomerOrderDraftFindOne(draftModel, draftId, customer);
      if (!draft) throw new AppError(404, 'ORDER_DRAFT_NOT_FOUND', 'Draft pesanan tidak ditemukan');
      if (draft.status !== 'reviewed') {
        await records.update(draft, { status: 'reviewed' });
      }
      return plain(draft);
    },

    async createFromSale(userId, { saleId, name, frequency, intervalCount }) {
      const customer = await findCustomer(userId);
      const sale = await dataRepository.createFromSaleSaleFindOne(saleModel, saleId, customer, saleItemModel);
      if (!sale) throw new AppError(404, 'SALE_NOT_REUSABLE', 'Transaksi lunas milik pelanggan tidak ditemukan');
      const items = (sale.items ?? []).map((item) => ({
        productId: item.productId,
        quantity: Number(item.quantity)
      })).filter((item) => item.productId && Number.isSafeInteger(item.quantity) && item.quantity > 0);
      if (!items.length) throw new AppError(409, 'SCHEDULE_ITEMS_UNAVAILABLE', 'Tidak ada produk aktif yang dapat dijadwalkan dari transaksi ini');

      const now = clock();
      const anchorDay = now.getUTCDate();
      const nextRunAt = advanceSchedule(now, frequency, intervalCount, anchorDay);
      const schedule = await dataRepository.createFromSaleCustomerOrderScheduleCreate(scheduleModel, customer, name, frequency, intervalCount, anchorDay, items, nextRunAt);
      return plain(schedule);
    },

    async setActive(userId, scheduleId, active) {
      const customer = await findCustomer(userId);
      const schedule = await dataRepository.setActiveCustomerOrderScheduleFindOne(scheduleModel, scheduleId, customer);
      if (!schedule) throw new AppError(404, 'ORDER_SCHEDULE_NOT_FOUND', 'Jadwal pesanan tidak ditemukan');
      if (active && !schedule.active) {
        schedule.nextRunAt = advanceSchedule(clock(), schedule.frequency, schedule.intervalCount, schedule.anchorDay);
      }
      schedule.active = active;
      await records.save(schedule);
      return plain(schedule);
    },

    async notifyDueSchedules() {
      const now = clock();
      return new TransactionManager(database).run(async (transaction) => {
        const dueSchedules = await dataRepository.notifyDueSchedulesCustomerOrderScheduleFindAll(scheduleModel, now, transaction);
        let notified = 0;
        for (const schedule of dueSchedules) {
          const customer = await dataRepository.notifyDueSchedulesCustomerFindByPk(customerModel, schedule, transaction);
          const draft = await dataRepository.notifyDueSchedulesCustomerOrderDraftCreate(draftModel, schedule, transaction);
          if (customer?.userId) {
            await dataRepository.notifyDueSchedulesUserNotificationCreate(notificationModel, customer, schedule, draft, transaction);
            notified += 1;
          }
          let nextRunAt = advanceSchedule(
            schedule.nextRunAt,
            schedule.frequency,
            schedule.intervalCount,
            schedule.anchorDay
          );
          while (nextRunAt <= now) {
            nextRunAt = advanceSchedule(
              nextRunAt,
              schedule.frequency,
              schedule.intervalCount,
              schedule.anchorDay
            );
          }
          await records.update(schedule, { nextRunAt }, { transaction });
        }
        return { processed: dueSchedules.length, notified };
      });
    }
  };
}

export const customerOrderScheduleService = createCustomerOrderScheduleService();
