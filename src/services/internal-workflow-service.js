import { InternalWorkflowRepository } from '../repositories/internal-workflow-repository.js';
import { AppError } from '../utils/errors.js';
const UUID_PATTERN = /^[0-9a-f-]{36}$/i;
const CASE_FIELDS = ['status', 'priority', 'assignedTo', 'dueAt', 'resolution'];
const historyDto = (row) => ({
  id: row.id, actorId: row.actorId, changedFields: row.changedFields, beforeValues: row.beforeValues, afterValues: row.afterValues, changedAt: row.changedAt
});
const priceRequestDto = (row) => ({
  id: row.id,
  productId: row.productId,
  productName: row.product.name,
  sku: row.product.sku,
  requestedPrice: row.requestedPrice,
  previousPrice: row.previousPrice,
  reason: row.reason,
  status: row.status,
  requestedBy: row.requestedBy,
  requesterName: row.requester.name,
  decidedBy: row.decidedBy,
  decisionNote: row.decisionNote,
  createdAt: row.createdAt
});
const announcementDto = (row) => ({
  id: row.id,
  title: row.title,
  body: row.body,
  branchId: row.branchId,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  createdAt: row.createdAt,
  read: row.reads.length > 0
});
const serviceCaseDto = (row) => ({
  id: row.id,
  customerId: row.customerId,
  customerName: row.customer?.name ?? null,
  saleId: row.saleId,
  title: row.title,
  description: row.description,
  category: row.category,
  priority: row.priority,
  status: row.status,
  assignedTo: row.assignedTo,
  assigneeName: row.assignee?.name ?? null,
  dueAt: row.dueAt,
  resolution: row.resolution,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt
});
const savedViewDto = (row) => ({ id: row.id, resource: row.resource, name: row.name, configuration: row.configuration, isDefault: row.isDefault });
const accessOf = (user) => ({ actorId: user.id, isAdmin: user.role === 'admin' });
export function createInternalWorkflowService(repository = new InternalWorkflowRepository()) {
  return {
    async productHistory(productId) {
      return (await repository.listProductHistory(productId)).map(historyDto);
    },
    async requestPriceChange(productId, { requestedPrice, reason }, actorId) {
      const product = await repository.findActiveProduct(productId);
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
      const row = await repository.createPriceRequest({
        productId, requestedPrice, previousPrice: product.salePrice, reason, requestedBy: actorId
      });
      return { id: row.id, status: row.status, requestedPrice: row.requestedPrice, previousPrice: row.previousPrice, createdAt: row.createdAt };
    },
    async listPriceRequests(filter) {
      return (await repository.listPriceRequests(filter)).map(priceRequestDto);
    },
    /** The requester cannot decide their own request, and an approval fails if the price moved since the request. */
    decidePriceRequest(id, { decision, note }, actorId) {
      return repository.transaction(async (transaction) => {
        const request = await repository.findPriceRequestForUpdate(id, transaction);
        if (!request || request.status !== 'pending') {
          throw new AppError(409, 'PRICE_REQUEST_NOT_PENDING', 'Permintaan harga sudah diputuskan atau tidak ditemukan');
        }
        if (request.requestedBy === actorId) throw new AppError(403, 'SELF_APPROVAL_DENIED', 'Pemohon tidak dapat menyetujui permintaan sendiri');
        if (decision === 'approved') {
          const applied = await repository.applyProductPrice({
            productId: request.productId, previousPrice: request.previousPrice, newPrice: request.requestedPrice, actorId
          }, transaction);
          if (!applied) throw new AppError(409, 'PRODUCT_PRICE_CHANGED', 'Harga berubah setelah permintaan dibuat; ajukan permintaan baru');
        }
        const saved = await repository.decidePriceRequest(id, { status: decision, decidedBy: actorId, decisionNote: note }, transaction);
        return { id: saved.id, status: saved.status, decidedAt: saved.decidedAt };
      });
    },
    async setReplacement(productId, { replacementProductId, reason }, actorId) {
      if (productId === replacementProductId) throw new AppError(400, 'PRODUCT_REPLACEMENT_SELF', 'Produk tidak dapat menggantikan dirinya sendiri');
      if (await repository.countProducts([productId, replacementProductId]) !== 2) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk asal atau pengganti tidak ditemukan');
      }
      const row = await repository.upsertReplacement({ productId, replacementProductId, reason, createdBy: actorId });
      return { productId: row.productId, replacementProductId: row.replacementProductId, reason: row.reason };
    },
    async getReplacement(productId) {
      const row = await repository.findReplacement(productId);
      return row ? {
        productId: row.productId,
        replacementProductId: row.replacementProductId,
        replacementName: row.replacement.name,
        replacementSku: row.replacement.sku,
        reason: row.reason,
        createdAt: row.createdAt
      } : null;
    },
    async removeReplacement(productId) {
      await repository.deleteReplacement(productId);
      return { deleted: true };
    },

    /** Admins see every branch; other users see global notices plus those of the branches they can access. */
    async listAnnouncements(user, branchIds = []) {
      const rows = await repository.listActiveAnnouncements({
        userId: user.id,
        role: user.role,
        allBranches: user.role === 'admin',
        branchIds: branchIds.filter((id) => typeof id === 'string' && UUID_PATTERN.test(id))
      });
      return rows.map(announcementDto);
    },
    async createAnnouncement({ title, body, audienceRoles, branchId, startsAt, endsAt }, actorId) {
      const row = await repository.createAnnouncement({ title, body, audienceRoles, branchId, startsAt, endsAt, createdBy: actorId });
      return { id: row.id, title: row.title, body: row.body, startsAt: row.startsAt, endsAt: row.endsAt };
    },
    async markAnnouncementRead(id, userId) {
      await repository.markAnnouncementRead(id, userId);
      return { read: true };
    },

    async listServiceCases({ status, priority, limit }, user) {
      return (await repository.listServiceCases({ status, priority, limit, ...accessOf(user) })).map(serviceCaseDto);
    },
    async createServiceCase(body, actorId) {
      const { customerId, saleId, title, description, category, priority, assignedTo, dueAt } = body;
      const row = await repository.createServiceCase(
        { customerId, saleId, title, description, category, priority, assignedTo, dueAt, createdBy: actorId },
        { actorId, eventType: 'created', note: 'Kasus dibuat' }
      );
      return { id: row.id, status: 'open' };
    },
    async updateServiceCase(id, body, user) {
      const changes = Object.fromEntries(CASE_FIELDS.filter((field) => Object.hasOwn(body, field)).map((field) => [field, body[field]]));
      if (body.status === 'resolved') changes.resolvedAt = new Date();
      const row = await repository.updateServiceCase(id, changes, accessOf(user), (updated) => ({
        actorId: user.id, eventType: 'updated', note: body.note ?? `Status: ${updated.status}`
      }));
      if (!row) throw new AppError(404, 'SERVICE_CASE_NOT_FOUND', 'Kasus layanan tidak ditemukan atau bukan tanggung jawab pengguna ini');
      return { id: row.id, status: row.status, priority: row.priority, assignedTo: row.assignedTo, resolution: row.resolution, updatedAt: row.updatedAt };
    },
    async listServiceCaseEvents(id, user) {
      const rows = await repository.listServiceCaseEvents(id, accessOf(user));
      return rows.map((row) => ({ id: row.id, actorId: row.actorId, eventType: row.eventType, note: row.note, createdAt: row.createdAt }));
    },

    async listSavedViews(userId) {
      return (await repository.listSavedViews(userId)).map((row) => ({ ...savedViewDto(row), updatedAt: row.updatedAt }));
    },
    async saveView({ resource, name, configuration, isDefault }, userId) {
      return savedViewDto(await repository.saveView({ userId, resource, name, configuration, isDefault }));
    },
    async deleteSavedView(id, userId) {
      await repository.deleteSavedView(id, userId);
      return { deleted: true };
    },
    async getPreference(userId, key) {
      const row = await repository.findPreference(userId, key);
      return row ? { value: row.value, updatedAt: row.updatedAt } : null;
    },
    async savePreference(userId, key, value) {
      await repository.savePreference(userId, key, value);
      return { key, value };
    },

    vendorScorecard: (range) => repository.vendorScorecard(range)
  };
}
export const internalWorkflowService = createInternalWorkflowService();
