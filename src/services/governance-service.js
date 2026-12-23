import { createHash } from 'node:crypto';
import { GovernanceRepository } from '../repositories/governance-repository.js';
import { AppError } from '../utils/errors.js';
const accessReviewItemDto = (row) => ({
  id: row.id,
  userId: row.userId,
  name: row.user.name,
  email: row.user.email,
  roleCode: row.roleCode,
  branchIds: row.branchIds,
  decision: row.decision,
  decisionNote: row.decisionNote,
  reviewedAt: row.reviewedAt
});
const sensitiveExportDto = (row) => ({
  id: row.id,
  requesterId: row.requesterId,
  exportType: row.exportType,
  filters: row.filters,
  reason: row.reason,
  status: row.status,
  approverId: row.approverId,
  decisionNote: row.decisionNote,
  approvedAt: row.approvedAt,
  expiresAt: row.expiresAt,
  createdAt: row.createdAt
});
const kpiDto = (row) => ({
  id: row.id, code: row.code, label: row.label, metric: row.metric, active: row.active, displayOrder: row.displayOrder
});
const contractPriceDto = (row) => ({
  itemId: row.itemId,
  itemName: row.product?.name ?? row.rawMaterial?.name ?? null,
  vendorId: row.contract.vendor.id,
  vendorName: row.contract.vendor.name,
  unitCost: row.unitCost,
  startDate: row.contract.startDate,
  endDate: row.contract.endDate,
  paymentTermDays: row.contract.paymentTermDays
});
export function createGovernanceService(repository = new GovernanceRepository()) {
  return {
    listAccessReviews: () => repository.listAccessReviews(),
    async createAccessReview({ name, dueAt }, actorId) {
      return { id: await repository.createAccessReview({ name, dueAt, createdBy: actorId }) };
    },
    async listAccessReviewItems(campaignId) {
      return (await repository.listAccessReviewItems(campaignId)).map(accessReviewItemDto);
    },
    async decideAccessReviewItem(itemId, { decision, note }, actorId) {
      if (!await repository.decideAccessReviewItem(itemId, { decision, note, reviewedBy: actorId })) {
        throw new AppError(404, 'ACCESS_REVIEW_ITEM_NOT_FOUND', 'Item tinjauan akses tidak ditemukan atau sudah ditutup');
      }
      return { id: itemId };
    },
    async completeAccessReview(campaignId) {
      if (!await repository.completeAccessReview(campaignId)) {
        throw new AppError(409, 'ACCESS_REVIEW_INCOMPLETE', 'Selesaikan semua keputusan sebelum menutup tinjauan');
      }
      return { id: campaignId };
    },

    async listSensitiveExports() {
      return (await repository.listSensitiveExports()).map(sensitiveExportDto);
    },
    async requestSensitiveExport({ exportType, filters, reason }, actorId) {
      return { id: await repository.createSensitiveExport({ requesterId: actorId, exportType, filters, reason }), status: 'pending' };
    },
    /** Four-eyes rule: the requester can never decide their own request. */
    async decideSensitiveExport(id, { decision, note }, actorId) {
      const row = await repository.decideSensitiveExport(id, { decision, note, approverId: actorId });
      if (!row) {
        throw new AppError(409, 'EXPORT_APPROVAL_DENIED', 'Permintaan tidak ada, sudah diputuskan, atau pemohon tidak boleh menyetujui permintaannya sendiri');
      }
      return { id: row.id, status: row.status, expiresAt: row.expiresAt };
    },
    /** The approver cannot run the export they approved; each approval is usable once before it expires. */
    async consumeSensitiveExport(id, actorId) {
      const row = await repository.consumeSensitiveExport(id, actorId);
      if (!row) {
        throw new AppError(403, 'EXPORT_NOT_APPROVED', 'Persetujuan belum ada, kedaluwarsa, atau pelaksana harus berbeda dari penyetuju');
      }
      return { exportType: row.exportType, filters: row.filters, requesterId: row.requesterId };
    },

    async listKpis() {
      return (await repository.listKpis()).map(kpiDto);
    },
    async createKpi({ code, label, metric, displayOrder }, actorId) {
      const row = await repository.createKpi({ code, label, metric, displayOrder, createdBy: actorId });
      return { id: row.id, code: row.code, label: row.label, metric: row.metric, active: row.active };
    },
    summarizeKpis: (range) => repository.summarizeKpis(range),
    listSalesAnomalies: () => repository.listSalesAnomalies(),

    /** Session ids are stored only as SHA-256 hashes. */
    async recordStorefrontEvent({ sessionId, eventId, eventName, productId, saleId, branchId }) {
      const sessionHash = createHash('sha256').update(sessionId).digest('hex');
      await repository.recordStorefrontEvent({ sessionHash, eventId, eventName, productId, saleId, branchId });
      return { accepted: true };
    },
    storefrontFunnel: (range) => repository.storefrontFunnel(range),
    storefrontAffinity: () => repository.storefrontAffinity(),
    async vendorPriceComparison(itemType) {
      return (await repository.listActiveContractPrices(itemType)).map(contractPriceDto);
    }
  };
}
export const governanceService = createGovernanceService();
