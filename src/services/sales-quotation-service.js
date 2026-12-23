import { randomUUID } from 'node:crypto';
import { SalesQuotationRepository } from '../repositories/sales-quotation-repository.js';
import { AppError } from '../utils/errors.js';
const TRANSITIONS = { draft: ['sent'], sent: ['accepted', 'rejected', 'expired'] };
const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
/** Line amounts, discount and tax are always computed on the server. */
export function quotationTotals(input) {
  const lines = input.lines.map((line) => ({ ...line, amount: roundMoney(Number(line.quantity) * Number(line.unitPrice)) }));
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.amount, 0));
  const discountAmount = Number(input.discountAmount ?? 0);
  if (discountAmount > subtotal) throw new AppError(400, 'QUOTE_DISCOUNT_EXCEEDS_SUBTOTAL', 'Diskon tidak boleh melebihi subtotal penawaran');
  const taxRate = Number(input.taxRate ?? 0);
  const taxAmount = roundMoney((subtotal - discountAmount) * taxRate / 100);
  return { lines, subtotal, discountAmount, taxRate, taxAmount, total: roundMoney(subtotal - discountAmount + taxAmount) };
}
const quotationValues = (body) => ({
  customerName: body.customerName,
  customerContact: body.customerContact,
  issuedOn: body.issuedOn,
  validUntil: body.validUntil,
  notes: body.notes,
  ...quotationTotals(body)
});
const summaryDto = (row) => ({ id: row.id, quoteNumber: row.quoteNumber, status: row.status, total: row.total });
const quotationDto = (row) => ({
  id: row.id,
  quoteNumber: row.quoteNumber,
  customerName: row.customerName,
  customerContact: row.customerContact,
  issuedOn: row.issuedOn,
  validUntil: row.validUntil,
  status: row.status,
  lines: row.lines,
  subtotal: row.subtotal,
  discountAmount: row.discountAmount,
  taxRate: row.taxRate,
  taxAmount: row.taxAmount,
  total: row.total,
  notes: row.notes,
  createdAt: row.createdAt
});
const newQuoteNumber = () => `QT-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
const todayIso = () => new Date().toISOString().slice(0, 10);
export function createSalesQuotationService(repository = new SalesQuotationRepository()) {
  return {
    async list(filter) {
      return (await repository.list(filter)).map(quotationDto);
    },
    async create(body, actorId) {
      return summaryDto(await repository.create({ ...quotationValues(body), quoteNumber: newQuoteNumber(), createdBy: actorId }));
    },
    async update(id, body) {
      const row = await repository.updateDraft(id, quotationValues(body));
      if (!row) throw new AppError(409, 'QUOTE_NOT_EDITABLE', 'Penawaran tidak ditemukan atau statusnya bukan draft');
      return summaryDto(row);
    },
    /** Allowed: draft -> sent -> accepted | rejected | expired. Accepting requires the quotation to still be valid. */
    changeStatus(id, status) {
      return repository.transaction(async (transaction) => {
        const quote = await repository.findForUpdate(id, transaction);
        if (!quote) throw new AppError(404, 'QUOTE_NOT_FOUND', 'Penawaran tidak ditemukan');
        if (!TRANSITIONS[quote.status]?.includes(status)) {
          throw new AppError(409, 'QUOTE_INVALID_TRANSITION', `Status ${quote.status} tidak dapat diubah menjadi ${status}`);
        }
        if (status === 'accepted' && quote.validUntil && quote.validUntil < todayIso()) {
          throw new AppError(409, 'QUOTE_EXPIRED', 'Penawaran sudah melewati tanggal berlakunya');
        }
        const saved = await repository.setStatus(id, status, transaction);
        return { id: saved.id, status: saved.status };
      });
    },
    async remove(id) {
      if (!await repository.deleteDraft(id)) throw new AppError(409, 'QUOTE_NOT_DELETABLE', 'Hanya penawaran draft yang dapat dihapus');
      return { deleted: true };
    }
  };
}
export const salesQuotationService = createSalesQuotationService();
