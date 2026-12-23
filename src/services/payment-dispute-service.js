import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { PaymentDisputeDataRepository } from '../repositories/payment-dispute-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new PaymentDisputeDataRepository();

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
  db,
  models = PaymentDisputeDataRepository.modelsDefaults
} = {}) {
  const transactionManager = new TransactionManager(db);
  const withHistory = dataRepository.createPaymentDisputeServiceCondition(models);

  return {
    async list({ page = 1, limit = 20, status } = {}) {
      const result = await dataRepository.listPaymentDisputeFindAndCountAll(models, status, withHistory, limit, page);
      return {
        data: result.rows.map(plain),
        pagination: { page, limit, total: result.count, totalPages: Math.ceil(result.count / limit) }
      };
    },

    async create(input, actorId) {
      return transactionManager.run(async (transaction) => {
        if (input.saleId && !await dataRepository.createSaleFindByPk(models, input, transaction)) {
          throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi terkait tidak ditemukan');
        }
        const dispute = await dataRepository.createPaymentDisputeCreate(models, input, actorId, transaction);
        await dataRepository.createPaymentDisputeEventCreate(models, dispute, input, actorId, transaction);
        return plain(await dataRepository.createPaymentDisputeFindByPk(models, dispute, withHistory, transaction));
      });
    },

    async changeStatus({ id, status, resolutionNote }, actorId) {
      return transactionManager.run(async (transaction) => {
        const dispute = await dataRepository.changeStatusPaymentDisputeFindByPk2(models, id, transaction);
        if (!dispute) throw new AppError(404, 'PAYMENT_DISPUTE_NOT_FOUND', 'Sengketa pembayaran tidak ditemukan');
        if (!allowedTransitions[dispute.status]?.has(status)) {
          throw new AppError(409, 'INVALID_DISPUTE_TRANSITION', `Status sengketa tidak dapat diubah dari ${dispute.status} menjadi ${status}`);
        }
        if (terminalStatuses.has(status) && !resolutionNote?.trim()) {
          throw new AppError(400, 'RESOLUTION_NOTE_REQUIRED', 'Catatan hasil penyelesaian wajib diisi');
        }
        const previousStatus = dispute.status;
        await records.update(dispute, {
          status,
          resolutionNote: terminalStatuses.has(status) ? resolutionNote.trim() : null,
          resolvedAt: terminalStatuses.has(status) ? new Date() : null,
          updatedBy: actorId
        }, { transaction });
        await dataRepository.changeStatusPaymentDisputeEventCreate2(models, dispute, previousStatus, status, resolutionNote, actorId, transaction);
        return plain(await dataRepository.changeStatusPaymentDisputeFindByPk3(models, dispute, withHistory, transaction));
      });
    }
  };
}

export const paymentDisputeService = createPaymentDisputeService();
