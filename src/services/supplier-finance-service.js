import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const money = (value) => Math.round(Number(value) * 100);
const amount = (cents) => (cents / 100).toFixed(2);

export function createSupplierFinanceService({ db = sequelize } = {}) {
  async function previewStatement(input, transaction) {
    const vendor = await db.query('SELECT id FROM vendors WHERE id = :vendorId', {
      replacements: { vendorId: input.vendorId }, type: QueryTypes.SELECT, transaction
    });
    if (!vendor.length) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Supplier tidak ditemukan');
    const existing = await db.query(`
      SELECT id, reference, total, settled_amount, status
      FROM accounting_open_items
      WHERE kind = 'payable' AND vendor_id = :vendorId
        AND lower(reference) IN (:references)
      ORDER BY created_at DESC`, {
      replacements: {
        vendorId: input.vendorId,
        references: [...new Set(input.lines.map((entry) => entry.invoiceReference.trim().toLowerCase()))]
      }, type: QueryTypes.SELECT, transaction
    });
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
    return db.transaction(async (transaction) => {
      const result = await previewStatement(input, transaction);
      const id = randomUUID();
      await db.query(`INSERT INTO supplier_statement_reconciliations
        (id, vendor_id, statement_reference, statement_date, line_count, matched_count, discrepancy_count, created_by)
        VALUES (:id, :vendorId, :reference, :date, :lineCount, :matched, :discrepancies, :createdBy)`, {
        replacements: {
          id, vendorId: input.vendorId, reference: input.statementReference,
          date: input.statementDate, lineCount: result.lines.length,
          matched: result.matchedCount, discrepancies: result.discrepancyCount, createdBy: userId
        }, transaction
      });
      for (const line of result.lines) {
        await db.query(`INSERT INTO supplier_statement_reconciliation_lines
          (id, reconciliation_id, invoice_reference, statement_amount, open_item_id, system_amount, variance, result)
          VALUES (:id, :parent, :reference, :statement, :openItem, :system, :variance, :result)`, {
          replacements: {
            id: randomUUID(), parent: id, reference: line.invoiceReference,
            statement: line.statementAmount, openItem: line.openItemId,
            system: line.systemAmount,
            variance: line.systemAmount === null ? null : (Number(line.statementAmount) - line.systemAmount).toFixed(2),
            result: line.result
          }, transaction
        });
      }
      return { id, ...result, status: 'reviewed' };
    });
  }

  async function listReconciliations(limit) {
    return db.query(`SELECT r.id, r.vendor_id AS "vendorId", v.name AS "vendorName",
        r.statement_reference AS "statementReference", r.statement_date AS "statementDate",
        r.line_count AS "lineCount", r.matched_count AS "matchedCount",
        r.discrepancy_count AS "discrepancyCount", r.status, r.created_at AS "createdAt"
      FROM supplier_statement_reconciliations r
      JOIN vendors v ON v.id = r.vendor_id ORDER BY r.created_at DESC LIMIT :limit`, {
      replacements: { limit }, type: QueryTypes.SELECT
    });
  }

  async function createPaymentBatch(input, userId) {
    return db.transaction(async (transaction) => {
      const ids = input.items.map((item) => item.openItemId);
      if (new Set(ids).size !== ids.length) throw new AppError(400, 'DUPLICATE_BATCH_ITEM', 'Invoice tidak boleh dipilih dua kali');
      const payables = await db.query(`SELECT id, vendor_id, reference, total, settled_amount, due_date
        FROM accounting_open_items WHERE id IN (:ids) AND kind = 'payable' AND status <> 'paid'
        ORDER BY id FOR UPDATE`, {
        replacements: { ids }, type: QueryTypes.SELECT, transaction
      });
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
      await db.query(`INSERT INTO supplier_payment_batches
        (id, batch_reference, payment_date, item_count, gross_total, discount_total, net_total, cash_available, created_by)
        VALUES (:id, :reference, :date, :count, :gross, :discount, :net, :cash, :createdBy)`, {
        replacements: {
          id, reference: input.batchReference, date: input.paymentDate, count: lines.length,
          gross: amount(grossCents), discount: amount(discountCents), net: amount(netCents),
          cash: input.cashAvailable ?? null, createdBy: userId
        }, transaction
      });
      for (const line of lines) {
        await db.query(`INSERT INTO supplier_payment_batch_lines
          (id, batch_id, open_item_id, vendor_id, reference, gross_amount, discount_percent, discount_deadline, discount_amount, net_amount)
          VALUES (:id, :batch, :openItem, :vendor, :reference, :gross, :percent, :deadline, :discount, :net)`, {
          replacements: {
            id: randomUUID(), batch: id, openItem: line.payable.id, vendor: line.payable.vendor_id,
            reference: line.payable.reference, gross: amount(line.outstanding), percent: line.percent,
            deadline: line.deadline, discount: amount(line.discount), net: amount(line.outstanding - line.discount)
          }, transaction
        });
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
    const [batch] = await db.query(`UPDATE supplier_payment_batches SET status = 'reviewed', reviewed_by = :userId,
      reviewed_at = now(), updated_at = now() WHERE id = :id AND status = 'draft'
      RETURNING id, batch_reference AS "batchReference", payment_date AS "paymentDate", status,
        item_count AS "itemCount", gross_total AS "grossTotal", discount_total AS "discountTotal",
        net_total AS "netTotal", cash_available AS "cashAvailable", reviewed_at AS "reviewedAt"`, {
      replacements: { id, userId }, type: QueryTypes.SELECT
    });
    if (!batch) throw new AppError(409, 'BATCH_NOT_REVIEWABLE', 'Batch tidak ditemukan atau sudah ditinjau');
    return batch;
  }

  return { previewStatement, reconcileStatement, listReconciliations, createPaymentBatch, reviewPaymentBatch };
}

export const supplierFinanceService = createSupplierFinanceService();
