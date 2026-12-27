import { randomUUID } from 'node:crypto';
import { AdminRegisterRepository } from '../repositories/admin-register-repository.js';
import { AppError } from '../utils/errors.js';
import { OperationalRegisterLookupRepository } from '../repositories/operational-register-lookup-repository.js';
function validateModuleData(module, data) {
  const result = module.schema.validate(data, { abortEarly: false, convert: true });
  if (result.error) {
    // Name the field by its form label so the message is actionable for the user.
    const labelOf = (key) => module.fields.find((item) => item.key === key)?.label ?? key;
    const reason = (detail) => {
      if (detail.type === 'any.required' || detail.context?.value === '') return 'wajib diisi';
      if (detail.type === 'date.base' || detail.type === 'date.format') return 'tanggal tidak valid';
      if (detail.type === 'any.only') return 'pilih salah satu pilihan';
      if (detail.type === 'string.guid') return 'pilih dari daftar';
      if (detail.type === 'object.unknown') return 'isian tidak dikenal';
      return detail.message;
    };
    const messages = [...new Set(result.error.details.map((detail) => `${labelOf(detail.path[0])} ${reason(detail)}`))];
    throw new AppError(400, 'OPERATIONAL_RECORD_INVALID', messages.join('; '));
  }
  if (result.value.startsOn && result.value.endsOn && result.value.startsOn > result.value.endsOn) {
    throw new AppError(400, 'OPERATIONAL_DATE_RANGE_INVALID', 'Tanggal akhir harus sama atau setelah tanggal mulai');
  }
  if (result.value.primaryCustomerReference
    && result.value.primaryCustomerReference === result.value.duplicateCustomerReference) {
    throw new AppError(400, 'OPERATIONAL_DUPLICATE_SAME_CUSTOMER', 'Akun utama dan akun duplikat harus pelanggan yang berbeda');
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
  // Lets the client hide "approve" on the viewer's own records (the review endpoint still enforces this).
  createdBy: row.createdBy,
  createdByName: row.creator.name,
  reviewedByName: row.reviewer?.name ?? null,
  reviewedAt: row.reviewedAt
});
function referenceField(module, fieldKey) {
  const field = module.fields.find((item) => item.key === fieldKey && item.type === 'reference');
  if (!field) throw new AppError(404, 'OPERATIONAL_REFERENCE_FIELD_NOT_FOUND', 'Isian pilihan tidak ditemukan pada modul ini');
  return field;
}
/**
 * Replaces each picked id with the row's readable value, keeps the id as `<key>Id`, and copies the
 * source's fill values into sibling fields the module defines (e.g. product name next to the SKU).
 */
async function resolveReferences(module, data, lookups) {
  const resolved = { ...data };
  for (const field of module.fields.filter((item) => item.type === 'reference')) {
    const id = data[field.key];
    if (!id) continue;
    const option = await lookups.findById(field.source, id);
    if (!option) {
      throw new AppError(400, 'OPERATIONAL_REFERENCE_NOT_FOUND', `${field.label}: data tidak ditemukan atau sudah nonaktif`);
    }
    resolved[field.key] = option.value;
    resolved[`${field.key}Id`] = option.id;
    for (const [key, value] of Object.entries(option.fill)) {
      // Never overwrite another picked field; it is resolved from its own id.
      if (module.fields.some((item) => item.key === key && item.type !== 'reference')) resolved[key] = value;
    }
  }
  return resolved;
}
export function createOperationalRegisterService(repository = new AdminRegisterRepository(), lookups = new OperationalRegisterLookupRepository()) {
  return {
    /** Picker options for a `reference` field, filtered by name/code/contact. */
    async lookup(module, fieldKey, search = '') {
      return lookups.search(referenceField(module, fieldKey).source, search);
    },
    async list(module, status = 'all') {
      return (await repository.listOperationalRecords(module.key, status)).map(recordDto);
    },
    async create(module, input, actorId) {
      const data = await resolveReferences(module, validateModuleData(module, input.data), lookups);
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
