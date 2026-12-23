import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PurchaseRequisitionRepository } from '../repositories/purchase-requisition-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
const sqlRepository = new PurchaseRequisitionRepository();

const id = () => randomUUID();

export const purchaseRequisitionService = {
  async list() {
    const requisitions = await sqlRepository.listPurchaseRequisitions();
    if (!requisitions.length) return [];
    const requisitionIds = requisitions.map((row) => row.id);
    const [lines, quotes] = await Promise.all([
      sqlRepository.listPurchaseRequisitionLines({ ids: requisitionIds }),
      sqlRepository.listPurchaseRfqQuotes({ ids: requisitionIds })
    ]);
    return requisitions.map((row) => ({
      ...row,
      lines: lines.filter((line) => line.requisition_id === row.id),
      quotes: quotes.filter((quote) => quote.requisition_id === row.id)
    }));
  },

  async create(input, actorId, branchId = null) {
    return transactions.run(async (transaction) => {
      const materialIds = input.lines.map((line) => line.rawMaterialId);
      const activeMaterials = await sqlRepository.createRawMaterials({ ids: materialIds }, transaction);
      if (activeMaterials.length !== new Set(materialIds).size) {
        throw new AppError(400, 'PURCHASE_REQUISITION_MATERIAL_INVALID', 'Semua bahan harus aktif dan tidak boleh berulang');
      }
      const reference = `PR-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const [created] = await sqlRepository.createInsertPurchaseRequisitions({ id: id(), reference, branchId, actorId, neededBy: input.neededBy ?? null, purpose: input.purpose }, transaction);
      for (const line of input.lines) {
        await sqlRepository.statement({ id: id(), requisitionId: created[0].id, rawMaterialId: line.rawMaterialId,
            quantity: line.quantity, estimatedUnitCost: line.estimatedUnitCost ?? null, notes: line.notes ?? null }, transaction);
      }
      return created[0];
    });
  },

  async review(requisitionId, input, reviewerId) {
    return transactions.run(async (transaction) => {
      const [rows] = await sqlRepository.reviewPurchaseRequisitions({ id: requisitionId }, transaction);
      const row = rows[0];
      if (!row) throw new AppError(404, 'PURCHASE_REQUISITION_NOT_FOUND', 'Permintaan pembelian tidak ditemukan');
      if (row.status !== 'pending') throw new AppError(409, 'PURCHASE_REQUISITION_REVIEWED', 'Permintaan pembelian sudah ditinjau');
      const [updated] = await sqlRepository.reviewUpdatePurchaseRequisitions({ id: requisitionId, status: input.status, reviewerId, note: input.note ?? null }, transaction);
      return updated[0];
    });
  },

  async recordQuote(requisitionId, input, actorId) {
    const requisition = await sqlRepository.recordQuotePurchaseRequisitions({ id: requisitionId });
    if (!requisition) throw new AppError(404, 'PURCHASE_REQUISITION_NOT_FOUND', 'Permintaan pembelian tidak ditemukan');
    if (requisition.status !== 'approved') throw new AppError(409, 'PURCHASE_REQUISITION_NOT_APPROVED', 'RFQ hanya dapat dicatat untuk permintaan yang disetujui');
    const vendor = await sqlRepository.recordQuoteVendors({ id: input.vendorId });
    if (!vendor) throw new AppError(400, 'PURCHASE_RFQ_VENDOR_INVALID', 'Pilih pemasok aktif');
    const [quote] = await sqlRepository.recordQuoteInsertPurchaseRfqQuotes({ id: id(), requisitionId, ...input, actorId });
    return quote[0];
  }
};
