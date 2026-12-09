import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer,
  CustomerOrderDraft,
  CustomerOrderSchedule,
  Sale,
  SaleItem,
  UserNotification
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  database = sequelize,
  customerModel = Customer,
  scheduleModel = CustomerOrderSchedule,
  draftModel = CustomerOrderDraft,
  saleModel = Sale,
  saleItemModel = SaleItem,
  notificationModel = UserNotification,
  clock = () => new Date()
} = {}) {
  async function findCustomer(userId) {
    const customer = await customerModel.findOne({ where: { userId, active: true } });
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async listMine(userId) {
      const customer = await findCustomer(userId);
      const schedules = await scheduleModel.findAll({
        where: { customerId: customer.id },
        order: [['active', 'DESC'], ['nextRunAt', 'ASC'], ['id', 'ASC']]
      });
      return schedules.map(plain);
    },

    async listMyDrafts(userId) {
      const customer = await findCustomer(userId);
      const drafts = await draftModel.findAll({
        where: { customerId: customer.id },
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
      return drafts.map(plain);
    },

    async markDraftReviewed(userId, draftId) {
      const customer = await findCustomer(userId);
      const draft = await draftModel.findOne({
        where: { id: draftId, customerId: customer.id }
      });
      if (!draft) throw new AppError(404, 'ORDER_DRAFT_NOT_FOUND', 'Draft pesanan tidak ditemukan');
      if (draft.status !== 'reviewed') {
        await draft.update({ status: 'reviewed' });
      }
      return plain(draft);
    },

    async createFromSale(userId, { saleId, name, frequency, intervalCount }) {
      const customer = await findCustomer(userId);
      const sale = await saleModel.findOne({
        where: { id: saleId, customerId: customer.id, status: 'done' },
        include: [{ model: saleItemModel, as: 'items' }]
      });
      if (!sale) throw new AppError(404, 'SALE_NOT_REUSABLE', 'Transaksi lunas milik pelanggan tidak ditemukan');
      const items = (sale.items ?? []).map((item) => ({
        productId: item.productId,
        quantity: Number(item.quantity)
      })).filter((item) => item.productId && Number.isSafeInteger(item.quantity) && item.quantity > 0);
      if (!items.length) throw new AppError(409, 'SCHEDULE_ITEMS_UNAVAILABLE', 'Tidak ada produk aktif yang dapat dijadwalkan dari transaksi ini');

      const now = clock();
      const anchorDay = now.getUTCDate();
      const nextRunAt = advanceSchedule(now, frequency, intervalCount, anchorDay);
      const schedule = await scheduleModel.create({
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
      return plain(schedule);
    },

    async setActive(userId, scheduleId, active) {
      const customer = await findCustomer(userId);
      const schedule = await scheduleModel.findOne({
        where: { id: scheduleId, customerId: customer.id }
      });
      if (!schedule) throw new AppError(404, 'ORDER_SCHEDULE_NOT_FOUND', 'Jadwal pesanan tidak ditemukan');
      if (active && !schedule.active) {
        schedule.nextRunAt = advanceSchedule(clock(), schedule.frequency, schedule.intervalCount, schedule.anchorDay);
      }
      schedule.active = active;
      await schedule.save();
      return plain(schedule);
    },

    async notifyDueSchedules() {
      const now = clock();
      return database.transaction(async (transaction) => {
        const dueSchedules = await scheduleModel.findAll({
          where: { active: true, nextRunAt: { [Op.lte]: now } },
          order: [['nextRunAt', 'ASC'], ['id', 'ASC']],
          limit: 100,
          transaction,
          lock: transaction.LOCK.UPDATE,
          skipLocked: true
        });
        let notified = 0;
        for (const schedule of dueSchedules) {
          const customer = await customerModel.findByPk(schedule.customerId, { transaction });
          const draft = await draftModel.create({
            id: randomUUID(),
            scheduleId: schedule.id,
            customerId: schedule.customerId,
            scheduledFor: schedule.nextRunAt,
            items: schedule.items,
            status: 'pending'
          }, { transaction });
          if (customer?.userId) {
            await notificationModel.create({
              id: randomUUID(),
              userId: customer.userId,
              category: 'order',
              title: 'Jadwal pesanan berulang',
              body: `Draft pesanan "${schedule.name}" siap ditinjau. Periksa stok dan harga sebelum checkout.`,
              data: { orderScheduleId: schedule.id, orderDraftId: draft.id, action: 'review_recurring_order' }
            }, { transaction });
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
          await schedule.update({ nextRunAt }, { transaction });
        }
        return { processed: dueSchedules.length, notified };
      });
    }
  };
}

export const customerOrderScheduleService = createCustomerOrderScheduleService();
