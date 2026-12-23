import { AdminRegisterRepository } from '../repositories/admin-register-repository.js';
import { AppError } from '../utils/errors.js';
const validTransitions = { draft: ['exported'], exported: ['submitted'], submitted: ['accepted', 'rejected'], rejected: ['submitted'] };
/** The API exposes this resource with database column names (snake_case). */
const submissionDto = (row) => ({
  id: row.id,
  document_type: row.documentType,
  period_start: row.periodStart,
  period_end: row.periodEnd,
  document_count: row.documentCount,
  tax_amount: row.taxAmount,
  external_reference: row.externalReference,
  status: row.status,
  notes: row.notes,
  created_by: row.createdBy,
  submitted_at: row.submittedAt,
  created_at: row.createdAt,
  updated_at: row.updatedAt
});
export function createManualTaxSubmissionService(repository = new AdminRegisterRepository()) {
  return {
    async list() {
      return (await repository.listTaxSubmissions()).map((row) => ({ ...submissionDto(row), created_by_name: row.creator.name }));
    },
    async create(input, userId) {
      if (input.periodEnd < input.periodStart) throw new AppError(400, 'INVALID_TAX_PERIOD', 'Akhir periode harus setelah atau sama dengan awal periode');
      return submissionDto(await repository.createTaxSubmission({
        documentType: input.documentType,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        documentCount: input.documentCount,
        taxAmount: input.taxAmount,
        externalReference: input.externalReference || null,
        notes: input.notes || null,
        createdBy: userId
      }));
    },
    /** Reference and notes are kept when omitted; the first submission time is kept across resubmissions. */
    update(id, input) {
      return repository.transaction(async (transaction) => {
        const current = await repository.findTaxSubmissionForUpdate(id, transaction);
        if (!current) throw new AppError(404, 'TAX_SUBMISSION_NOT_FOUND', 'Catatan pelaporan pajak tidak ditemukan');
        if (!validTransitions[current.status]?.includes(input.status)) {
          throw new AppError(409, 'INVALID_TAX_SUBMISSION_TRANSITION', `Status ${current.status} tidak dapat diubah menjadi ${input.status}`);
        }
        const row = await repository.updateTaxSubmission(id, {
          status: input.status,
          externalReference: input.externalReference || current.externalReference,
          notes: input.notes || current.notes,
          submittedAt: input.status === 'submitted' ? (current.submittedAt ?? new Date()) : current.submittedAt
        }, transaction);
        return submissionDto(row);
      });
    }
  };
}
export const manualTaxSubmissionService = createManualTaxSubmissionService();
