import { SupplierInvoiceCaptureRepository } from '../repositories/supplier-invoice-capture-repository.js';
import { AppError } from '../utils/errors.js';
import { extractSupplierInvoiceText } from './supplier-invoice-ocr-adapter.js';
/** Rupiah tolerance for rounding differences between invoice, order and receipt totals. */
const TOLERANCE = 0.02;
const captureDto = (row) => ({
  id: row.id,
  supplierName: row.supplierName,
  invoiceNumber: row.invoiceNumber,
  invoiceDate: row.invoiceDate,
  dueDate: row.dueDate,
  currency: row.currency,
  subtotal: row.subtotal,
  taxAmount: row.taxAmount,
  totalAmount: row.totalAmount,
  ocrText: row.ocrText,
  ocrProvider: row.ocrProvider,
  ocrError: row.ocrError,
  documentName: row.documentName,
  documentMime: row.documentMime,
  status: row.status,
  reviewNote: row.reviewNote,
  purchaseOrderId: row.purchaseOrderId,
  matchStatus: row.matchStatus,
  matchResult: row.matchResult,
  createdAt: row.createdAt,
  reviewedAt: row.reviewedAt
});
export function createSupplierInvoiceCaptureService(repository = new SupplierInvoiceCaptureRepository(), extractText = extractSupplierInvoiceText) {
  return {
    async list() {
      return (await repository.list()).map(captureDto);
    },
    async listMatchCandidates(supplierName = '') {
      const orders = await repository.listOrdersWithTotals({ supplierName: supplierName.trim() });
      return orders.map((order) => ({
        purchaseOrderId: order.id, status: order.status, orderDate: order.orderDate,
        supplierName: order.supplierName, orderTotal: order.orderTotal, receivedTotal: order.receivedTotal
      }));
    },
    async create(input, file, userId) {
      if (!file?.buffer?.length) throw new AppError(400, 'INVOICE_DOCUMENT_REQUIRED', 'Lampirkan dokumen tagihan');
      if (input.dueDate && input.dueDate < input.invoiceDate) throw new AppError(400, 'INVOICE_DUE_DATE_INVALID', 'Tanggal jatuh tempo tidak boleh sebelum tanggal tagihan');
      if (Math.abs(Number(input.totalAmount) - Number(input.subtotal) - Number(input.taxAmount ?? 0)) > TOLERANCE) {
        throw new AppError(400, 'INVOICE_TOTAL_MISMATCH', 'Total harus sama dengan subtotal ditambah pajak');
      }
      const ocr = await extractText(file);
      const row = await repository.create({
        supplierName: input.supplierName,
        invoiceNumber: input.invoiceNumber,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate || null,
        currency: input.currency,
        subtotal: input.subtotal,
        taxAmount: input.taxAmount ?? '0',
        totalAmount: input.totalAmount,
        ocrText: ocr.text,
        ocrProvider: ocr.provider,
        ocrError: ocr.error,
        documentName: file.originalname.slice(0, 255),
        documentMime: file.mimetype,
        documentData: file.buffer,
        createdBy: userId
      });
      const { purchaseOrderId, matchStatus, matchResult, reviewNote, reviewedAt, ...created } = captureDto(row);
      return { ...created, subtotal: Number(row.subtotal).toFixed(2), taxAmount: Number(row.taxAmount).toFixed(2), totalAmount: Number(row.totalAmount).toFixed(2) };
    },
    /** Approval requires a successful three-way match; each capture is decided once. */
    async review(id, { decision, note }, reviewerId) {
      if (decision === 'approved') {
        const capture = await repository.findMatchStatus(id);
        if (capture && capture.matchStatus !== 'matched') {
          throw new AppError(409, 'INVOICE_THREE_WAY_MATCH_REQUIRED', 'Tagihan hanya dapat disetujui setelah cocok dengan PO dan penerimaan barang');
        }
      }
      const row = await repository.decide(id, { status: decision, reviewNote: note?.trim() || null, reviewedBy: reviewerId, reviewedAt: new Date() });
      if (!row) {
        if (!await repository.exists(id)) throw new AppError(404, 'INVOICE_CAPTURE_NOT_FOUND', 'Tinjauan tagihan tidak ditemukan');
        throw new AppError(409, 'INVOICE_CAPTURE_ALREADY_REVIEWED', 'Tinjauan tagihan sudah diputuskan');
      }
      return { id: row.id, status: row.status, reviewNote: row.reviewNote, reviewedAt: row.reviewedAt };
    },
    /** Matches when the supplier name equals the vendor, the invoice equals the received value and does not exceed the order. */
    match(id, purchaseOrderId, actorId) {
      return repository.transaction(async (transaction) => {
        const capture = await repository.findForUpdate(id, transaction);
        if (!capture) throw new AppError(404, 'INVOICE_CAPTURE_NOT_FOUND', 'Tinjauan tagihan tidak ditemukan');
        if (capture.status !== 'pending_review') throw new AppError(409, 'INVOICE_CAPTURE_ALREADY_REVIEWED', 'Tagihan yang sudah diputuskan tidak dapat dicocokkan ulang');
        const [order] = await repository.listOrdersWithTotals({ purchaseOrderId, limit: 1, transaction });
        if (!order) throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Purchase order tidak ditemukan');
        const invoiceTotal = Number(capture.totalAmount);
        const orderTotal = Number(order.orderTotal);
        const receivedTotal = Number(order.receivedTotal);
        const supplierMatches = capture.supplierName.trim().toLocaleLowerCase() === order.supplierName.trim().toLocaleLowerCase();
        const receivedMatches = receivedTotal > 0 && Math.abs(invoiceTotal - receivedTotal) <= TOLERANCE;
        const withinOrder = invoiceTotal <= orderTotal + TOLERANCE;
        const matchResult = {
          supplierMatches, receivedMatches, withinOrder,
          invoiceTotal: invoiceTotal.toFixed(2), orderTotal: orderTotal.toFixed(2), receivedTotal: receivedTotal.toFixed(2),
          variance: (invoiceTotal - receivedTotal).toFixed(2), checkedAt: new Date().toISOString()
        };
        const row = await repository.update(id, {
          purchaseOrderId, matchStatus: supplierMatches && receivedMatches && withinOrder ? 'matched' : 'variance',
          matchResult, matchedBy: actorId, matchedAt: new Date()
        }, transaction);
        return { id: row.id, purchaseOrderId: row.purchaseOrderId, matchStatus: row.matchStatus, matchResult: row.matchResult, matchedAt: row.matchedAt };
      });
    },
    async getDocument(id) {
      const row = await repository.findDocument(id);
      if (!row) throw new AppError(404, 'INVOICE_CAPTURE_NOT_FOUND', 'Dokumen tagihan tidak ditemukan');
      return row;
    }
  };
}
export const supplierInvoiceCaptureService = createSupplierInvoiceCaptureService();
