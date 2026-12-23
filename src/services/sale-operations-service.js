import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { SaleOperationsRepository } from '../repositories/sale-operations-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createSaleOperationsService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new SaleOperationsRepository(db);
  return {
    async handoffTargets(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      return sqlRepository.null({ branchIds: scopedBranchIds });
    },
    async handoff({ saleId, toShiftId, actorId, reason, branchIds = null }) {
      return transactionManager.run(async (transaction) => {
        const [sale] = await sqlRepository.handoffSales({ saleId }, transaction);
        if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.status !== 'waiting') throw new AppError(409, 'SALE_NOT_OPEN', 'Hanya transaksi yang masih menunggu pembayaran dapat dipindahkan');
        if (!sale.fromShiftId) throw new AppError(409, 'SALE_SHIFT_REQUIRED', 'Transaksi harus terikat ke shift kasir asal sebelum dipindahkan');
        const [source] = await sqlRepository.handoffCashierShifts({ fromShiftId: sale.fromShiftId }, transaction);
        if (source?.userId !== actorId || source.status !== 'open') throw new AppError(403, 'SOURCE_CASHIER_CONFIRMATION_REQUIRED', 'Permintaan harus dibuat oleh kasir pemilik shift asal yang masih aktif');
        const [target] = await sqlRepository.handoffCashierShifts2({ toShiftId }, transaction);
        if (!target) throw new AppError(404, 'TARGET_SHIFT_NOT_OPEN', 'Shift kasir tujuan tidak aktif');
        if (sale.warehouseId !== target.warehouseId) throw new AppError(409, 'HANDOFF_BRANCH_MISMATCH', 'Transaksi hanya dapat dipindahkan ke shift pada gudang yang sama');
        if (Array.isArray(branchIds) && !branchIds.includes(target.branchId)) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.fromShiftId === target.id) throw new AppError(409, 'SAME_CASHIER_SHIFT', 'Transaksi sudah berada pada shift tujuan');
        const [handoff] = await sqlRepository.handoffInsertPosSaleHandoffs({ id: randomUUID(), saleId, fromShiftId: sale.fromShiftId, toShiftId, actorId, reason }, transaction);
        return handoff;
      });
    },
    async decideHandoff({ handoffId, actorId, decision, decisionNote = '', branchIds = null }) {
      return transactionManager.run(async (transaction) => {
        const [handoff] = await sqlRepository.decideHandoff({ handoffId }, transaction);
        if (!handoff) throw new AppError(404, 'HANDOFF_NOT_FOUND', 'Permintaan pemindahan tidak ditemukan');
        if (handoff.status !== 'pending') throw new AppError(409, 'HANDOFF_ALREADY_DECIDED', 'Permintaan pemindahan sudah diputuskan');
        if (Array.isArray(branchIds) && !branchIds.map(String).some((id) => id.toLowerCase() === String(handoff.branchId).toLowerCase())) {
          throw new AppError(404, 'HANDOFF_NOT_FOUND', 'Permintaan pemindahan tidak ditemukan');
        }
        if (handoff.targetUserId !== actorId) throw new AppError(403, 'HANDOFF_TARGET_CONFIRMATION_REQUIRED', 'Hanya kasir tujuan yang dapat mengonfirmasi pemindahan');
        if (handoff.targetShiftStatus !== 'open') throw new AppError(409, 'TARGET_SHIFT_NOT_OPEN', 'Shift kasir tujuan sudah tidak aktif');
        if (handoff.saleStatus !== 'waiting' || handoff.currentShiftId !== handoff.fromShiftId) {
          throw new AppError(409, 'SALE_CHANGED_DURING_HANDOFF', 'Status transaksi atau shift asal berubah sebelum dikonfirmasi');
        }
        if (decision === 'accepted') {
          await sqlRepository.statementUpdateSales({ toShiftId: handoff.toShiftId, saleId: handoff.saleId }, transaction);
        }
        const [updated] = await sqlRepository.statementUpdatePosSaleHandoffs({ handoffId, actorId, decision, decisionNote: decisionNote || null }, transaction);
        return updated;
      });
    },
    async handoffHistory(saleId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return sqlRepository.handoffHistory({ saleId, branchIds });
    },
    async pendingHandoffs(userId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return sqlRepository.pendingHandoffs({ userId, branchIds });
    },
    async addNote({ saleId, note, actorId }) {
      const [row] = await sqlRepository.addNote({ id: randomUUID(), saleId, note, actorId });
      if (!row) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
      return row;
    },
    async listNotes(saleId) {
      return sqlRepository.listNotes({ saleId });
    }
  };
}

export const saleOperationsService = createSaleOperationsService();
