import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { SupplierFinanceRepository } from '../repositories/supplier-finance-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const money = (value) => Math.round(Number(value) * 100);
const amount = (cents) => (cents / 100).toFixed(2);

export function createSupplierFinanceService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new SupplierFinanceRepository(db);
  async function previewStatement(input, transaction) {
    const vendor = await sqlRepository.previewStatementVendors({ vendorId: input.vendorId }, transaction);
    if (!vendor.length) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Supplier tidak ditemukan');
    const existing = await sqlRepository.previewStatementAccountingOpenItems({
        vendorId: input.vendorId,
        references: [...new Set(input.lines.map((entry) => entry.invoiceReference.trim().toLowerCase()))]
      }, transaction);
    const grouped = new Map();
    for (const item of existing) {
      const key = item.reference.toLowerCase();
      grouped.set(key, [...(grouped.get(key) ?? []), item]);
    }
    const seen = new Set();
    const lines = input.lines.map((line) => {
      const key = line.invoiceReference.trim().toLowerCase();
      const matches = grouped.get(key) ?? [];
      let result = 'unmatched';
      let openItem = null;
      if (seen.has(key) || matches.length > 1) result = 'possible_duplicate';
      else if (matches.length === 1) {
        [openItem] = matches;
        const outstanding = money(openItem.total) - money(openItem.settled_amount);
        result = outstanding === money(line.amount) ? 'matched' : 'amount_mismatch';
      }
      seen.add(key);
      return {
        invoiceReference: line.invoiceReference.trim(),
        statementAmount: Number(line.amount).toFixed(2),
        openItemId: openItem?.id ?? null,
        systemAmount: openItem ? (money(openItem.total) - money(openItem.settled_amount)) / 100 : null,
        result
      };
    });
    return {
      vendorId: input.vendorId,
      statementReference: input.statementReference,
      statementDate: input.statementDate,
      lines,
      matchedCount: lines.filter((line) => line.result === 'matched').length,
      discrepancyCount: lines.filter((line) => line.result !== 'matched').length
    };
  }

  async function reconcileStatement(input, userId) {
    return transactionManager.run(async (transaction) => {
      const result = await previewStatement(input, transaction);
      const id = randomUUID();
      await sqlRepository.reconcileStatement({
          id, vendorId: input.vendorId, reference: input.statementReference,
          date: input.statementDate, lineCount: result.lines.length,
          matched: result.matchedCount, discrepancies: result.discrepancyCount, createdBy: userId
        }, transaction);
      for (const line of result.lines) {
        await sqlRepository.statementInsertSupplierStatementReconciliationLines({
            id: randomUUID(), parent: id, reference: line.invoiceReference,
            statement: line.statementAmount, openItem: line.openItemId,
            system: line.systemAmount,
            variance: line.systemAmount === null ? null : (Number(line.statementAmount) - line.systemAmount).toFixed(2),
            result: line.result
          }, transaction);
      }
      return { id, ...result, status: 'reviewed' };
    });
  }

  async function listReconciliations(limit) {
    return sqlRepository.listReconciliations({ limit });
  }

  async function createPaymentBatch(input, userId) {
    return transactionManager.run(async (transaction) => {
      const ids = input.items.map((item) => item.openItemId);
      if (new Set(ids).size !== ids.length) throw new AppError(400, 'DUPLICATE_BATCH_ITEM', 'Invoice tidak boleh dipilih dua kali');
      const payables = await sqlRepository.createPaymentBatchAccountingOpenItems({ ids }, transaction);
      if (payables.length !== ids.length) throw new AppError(400, 'INVALID_PAYABLE_SELECTION', 'Satu atau lebih invoice tidak tersedia atau sudah lunas');
      const selected = new Map(input.items.map((item) => [item.openItemId, item]));
      let grossCents = 0;
      let discountCents = 0;
      const lines = payables.map((payable) => {
        const choice = selected.get(payable.id);
        const outstanding = money(payable.total) - money(payable.settled_amount);
        const applies = choice.discountPercent > 0 && choice.discountDeadline && input.paymentDate <= choice.discountDeadline;
        const discount = applies ? Math.floor(outstanding * choice.discountPercent / 100) : 0;
        grossCents += outstanding;
        discountCents += discount;
        return { payable, outstanding, discount, percent: applies ? choice.discountPercent : 0, deadline: choice.discountDeadline ?? null };
      });
      const netCents = grossCents - discountCents;
      const id = randomUUID();
      await sqlRepository.createPaymentBatchInsertSupplierPaymentBatches({
          id, reference: input.batchReference, date: input.paymentDate, count: lines.length,
          gross: amount(grossCents), discount: amount(discountCents), net: amount(netCents),
          cash: input.cashAvailable ?? null, createdBy: userId
        }, transaction);
      for (const line of lines) {
        await sqlRepository.statementInsertSupplierPaymentBatchLines({
            id: randomUUID(), batch: id, openItem: line.payable.id, vendor: line.payable.vendor_id,
            reference: line.payable.reference, gross: amount(line.outstanding), percent: line.percent,
            deadline: line.deadline, discount: amount(line.discount), net: amount(line.outstanding - line.discount)
          }, transaction);
      }
      return {
        id, batchReference: input.batchReference, paymentDate: input.paymentDate,
        itemCount: lines.length, grossTotal: amount(grossCents), discountTotal: amount(discountCents),
        netTotal: amount(netCents), cashAvailable: input.cashAvailable ?? null,
        cashShortfall: input.cashAvailable === null || input.cashAvailable === undefined
          ? null : amount(Math.max(0, netCents - money(input.cashAvailable))),
        status: 'draft', lines: lines.map((line) => ({
          openItemId: line.payable.id, reference: line.payable.reference,
          grossAmount: amount(line.outstanding), discountPercent: line.percent,
          discountAmount: amount(line.discount), netAmount: amount(line.outstanding - line.discount)
        }))
      };
    });
  }

  async function reviewPaymentBatch(id, userId) {
    const [batch] = await sqlRepository.reviewPaymentBatch({ id, userId });
    if (!batch) throw new AppError(409, 'BATCH_NOT_REVIEWABLE', 'Batch tidak ditemukan atau sudah ditinjau');
    return batch;
  }

  return { previewStatement, reconcileStatement, listReconciliations, createPaymentBatch, reviewPaymentBatch };
}

export const supplierFinanceService = createSupplierFinanceService();
