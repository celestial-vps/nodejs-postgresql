import { randomUUID } from 'node:crypto';
import { AdminRegisterRepository } from '../repositories/admin-register-repository.js';
import { AppError } from '../utils/errors.js';
function validateModuleData(module, data) {
  const result = module.schema.validate(data, { abortEarly: false, convert: true });
  if (result.error) {
    throw new AppError(400, 'OPERATIONAL_RECORD_INVALID', result.error.details
      .map((detail) => `${detail.path.join('.')}: ${detail.message}`).join('; '));
  }
  if (result.value.startsOn && result.value.endsOn && result.value.startsOn > result.value.endsOn) {
    throw new AppError(400, 'OPERATIONAL_DATE_RANGE_INVALID', 'Tanggal akhir harus sama atau setelah tanggal mulai');
  }
  if (result.value.periodStart && result.value.periodEnd && result.value.periodStart > result.value.periodEnd) {
    throw new AppError(400, 'OPERATIONAL_DATE_RANGE_INVALID', 'Tanggal akhir periode harus sama atau setelah tanggal awal');
  }
  return result.value;
}
const newReference = (moduleKey, id) =>
  `OPS-${moduleKey.slice(0, 8).toUpperCase()}-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${id.slice(0, 6).toUpperCase()}`;
const recordDto = (row) => ({
  id: row.id,
  moduleKey: row.moduleKey,
  reference: row.reference,
  title: row.title,
  data: row.data,
  status: row.status,
  reviewNote: row.reviewNote,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  createdByName: row.creator.name,
  reviewedByName: row.reviewer?.name ?? null,
  reviewedAt: row.reviewedAt
});
export function createOperationalRegisterService(repository = new AdminRegisterRepository()) {
  return {
    async list(module, status = 'all') {
      return (await repository.listOperationalRecords(module.key, status)).map(recordDto);
    },
    async create(module, input, actorId) {
      const data = validateModuleData(module, input.data);
      const id = randomUUID();
      const row = await repository.createOperationalRecord({
        id, moduleKey: module.key, reference: newReference(module.key, id), title: input.title.trim(), data, createdBy: actorId
      });
      return { id: row.id, moduleKey: row.moduleKey, reference: row.reference, title: row.title, data: row.data, status: row.status, createdAt: row.createdAt };
    },
    /** Pending records are approved or rejected by someone other than the creator; approved records can then be closed. */
    review(module, recordId, input, actorId) {
      return repository.transaction(async (transaction) => {
        const record = await repository.findOperationalRecordForUpdate(recordId, module.key, transaction);
        if (!record) throw new AppError(404, 'OPERATIONAL_RECORD_NOT_FOUND', 'Catatan operasional tidak ditemukan');
        if (input.decision === 'closed') {
          if (record.status !== 'approved') throw new AppError(409, 'OPERATIONAL_RECORD_NOT_APPROVED', 'Hanya catatan yang disetujui dapat ditutup');
        } else {
          if (record.status !== 'pending_review') throw new AppError(409, 'OPERATIONAL_RECORD_ALREADY_REVIEWED', 'Catatan sudah ditinjau');
          if (input.decision === 'approved' && record.createdBy === actorId) {
            throw new AppError(403, 'SELF_APPROVAL_DENIED', 'Pembuat catatan tidak dapat menyetujui catatannya sendiri');
          }
        }
        const updated = await repository.updateOperationalRecord(recordId, {
          status: input.decision, reviewNote: input.note?.trim() || null, reviewedBy: actorId, reviewedAt: new Date()
        }, transaction);
        return { id: updated.id, status: updated.status, reviewNote: updated.reviewNote, reviewedAt: updated.reviewedAt };
      });
    }
  };
}
export const operationalRegisterService = createOperationalRegisterService();
