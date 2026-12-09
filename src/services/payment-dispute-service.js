import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { PaymentDispute, PaymentDisputeEvent, Sale } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const plain = (value) => value?.get ? value.get({ plain: true }) : value;
const terminalStatuses = new Set(['won', 'lost', 'withdrawn']);
const allowedTransitions = {
  open: new Set(['submitted', 'withdrawn']),
  submitted: new Set(['won', 'lost', 'withdrawn']),
  won: new Set(),
  lost: new Set(),
  withdrawn: new Set()
};

export function createPaymentDisputeService({
  db = sequelize,
  models = { PaymentDispute, PaymentDisputeEvent, Sale }
} = {}) {
  const withHistory = [{ model: models.PaymentDisputeEvent, as: 'history' }];

  return {
    async list({ page = 1, limit = 20, status } = {}) {
      const result = await models.PaymentDispute.findAndCountAll({
        ...(status ? { where: { status } } : {}),
        include: withHistory,
        order: [
          ['responseDueAt', 'ASC'],
          ['createdAt', 'DESC'],
          [{ model: models.PaymentDisputeEvent, as: 'history' }, 'createdAt', 'ASC']
        ],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(plain),
        pagination: { page, limit, total: result.count, totalPages: Math.ceil(result.count / limit) }
      };
    },

    async create(input, actorId) {
      return db.transaction(async (transaction) => {
        if (input.saleId && !await models.Sale.findByPk(input.saleId, { transaction, lock: transaction.LOCK.SHARE })) {
          throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi terkait tidak ditemukan');
        }
        const dispute = await models.PaymentDispute.create({
          id: randomUUID(),
          ...input,
          status: 'open',
          createdBy: actorId,
          updatedBy: actorId
        }, { transaction });
        await models.PaymentDisputeEvent.create({
          id: randomUUID(),
          disputeId: dispute.id,
          eventType: 'created',
          status: 'open',
          note: input.evidenceSummary,
          actorId,
          createdAt: new Date()
        }, { transaction });
        return plain(await models.PaymentDispute.findByPk(dispute.id, {
          include: withHistory,
          transaction
        }));
      });
    },

    async changeStatus({ id, status, resolutionNote }, actorId) {
      return db.transaction(async (transaction) => {
        const dispute = await models.PaymentDispute.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!dispute) throw new AppError(404, 'PAYMENT_DISPUTE_NOT_FOUND', 'Sengketa pembayaran tidak ditemukan');
        if (!allowedTransitions[dispute.status]?.has(status)) {
          throw new AppError(409, 'INVALID_DISPUTE_TRANSITION', `Status sengketa tidak dapat diubah dari ${dispute.status} menjadi ${status}`);
        }
        if (terminalStatuses.has(status) && !resolutionNote?.trim()) {
          throw new AppError(400, 'RESOLUTION_NOTE_REQUIRED', 'Catatan hasil penyelesaian wajib diisi');
        }
        const previousStatus = dispute.status;
        await dispute.update({
          status,
          resolutionNote: terminalStatuses.has(status) ? resolutionNote.trim() : null,
          resolvedAt: terminalStatuses.has(status) ? new Date() : null,
          updatedBy: actorId
        }, { transaction });
        await models.PaymentDisputeEvent.create({
          id: randomUUID(),
          disputeId: dispute.id,
          eventType: 'status_changed',
          previousStatus,
          status,
          note: resolutionNote?.trim() || null,
          actorId,
          createdAt: new Date()
        }, { transaction });
        return plain(await models.PaymentDispute.findByPk(dispute.id, {
          include: withHistory,
          transaction
        }));
      });
    }
  };
}

export const paymentDisputeService = createPaymentDisputeService();
