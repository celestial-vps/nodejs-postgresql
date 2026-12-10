import { createHash, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const cents = (value) => Math.round(Number(value) * 100);
const amount = (value) => (value / 100).toFixed(2);

function csvRow(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ',' && !quoted) {
      cells.push(value.trim());
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new AppError(400, 'INVALID_BANK_CSV', 'CSV memiliki tanda kutip yang tidak berpasangan');
  cells.push(value.trim());
  return cells;
}

function parseBankCsv(csv) {
  if (typeof csv !== 'string' || Buffer.byteLength(csv, 'utf8') > 1024 * 1024) {
    throw new AppError(400, 'INVALID_BANK_CSV', 'CSV mutasi bank wajib diisi dan maksimal 1 MB');
  }
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2 || lines.length > 2001) {
    throw new AppError(400, 'INVALID_BANK_CSV', 'CSV harus berisi header dan 1-2000 baris mutasi');
  }
  const headers = csvRow(lines.shift()).map((value) => value.toLowerCase());
  for (const required of ['transaction_date', 'reference', 'direction', 'amount']) {
    if (!headers.includes(required)) {
      throw new AppError(400, 'INVALID_BANK_CSV', `Kolom ${required} wajib tersedia`);
    }
  }
  const columns = Object.fromEntries(headers.map((header, index) => [header, index]));
  return lines.map((line, index) => {
    const cells = csvRow(line);
    const row = {
      rowNumber: index + 2,
      transactionDate: cells[columns.transaction_date],
      reference: cells[columns.reference],
      description: columns.description === undefined ? null : cells[columns.description] || null,
      direction: cells[columns.direction]?.toLowerCase(),
      amount: cells[columns.amount]
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.transactionDate)
      || Number.isNaN(Date.parse(`${row.transactionDate}T00:00:00Z`))
      || !row.reference || !['credit', 'debit'].includes(row.direction)
      || !/^\d+(?:\.\d{1,2})?$/.test(row.amount) || Number(row.amount) <= 0) {
      throw new AppError(400, 'INVALID_BANK_CSV_ROW', `Format baris CSV ${row.rowNumber} tidak valid`);
    }
    return row;
  });
}

export function createPosOperationalControlsService({ db = sequelize } = {}) {
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function assertCashFundAccess(fundId, branchIds, transaction) {
    if (!Array.isArray(branchIds)) return;
    const [fund] = await db.query(
      'SELECT branch_id AS "branchId" FROM pos_cash_funds WHERE id = :fundId',
      { replacements: { fundId }, type: QueryTypes.SELECT, transaction }
    );
    if (!fund) throw new AppError(404, 'CASH_FUND_NOT_FOUND', 'Dana kas kecil tidak ditemukan');
    assertBranchAccess(fund.branchId, branchIds);
  }

  async function matchBankRow(row, transaction) {
    if (row.direction === 'credit') {
      const sales = await db.query(
        `SELECT id, total - gift_card_amount - store_credit_amount AS expected_amount
         FROM sales
         WHERE status = 'done' AND (payment_reference = :reference OR id::text = :reference)
           AND payment_method IN ('bank_transfer', 'card', 'qris', 'edc')
         FOR UPDATE`,
        { replacements: { reference: row.reference }, type: QueryTypes.SELECT, transaction }
      );
      if (sales.length > 1) return { matchType: 'ambiguous', matchedId: null, expectedAmount: null };
      if (sales.length === 1) {
        const sale = sales[0];
        const matched = cents(sale.expected_amount) === cents(row.amount);
        return {
          matchType: matched ? 'sale' : 'amount_mismatch',
          matchedId: sale.id,
          expectedAmount: sale.expected_amount
        };
      }
    }
    const items = await db.query(
      `SELECT oi.id, oi.kind, oi.total - oi.settled_amount AS expected_amount
       FROM accounting_open_items oi
       WHERE lower(oi.reference) = lower(:reference) AND oi.status <> 'paid'
       ORDER BY oi.created_at DESC
       FOR UPDATE`,
      { replacements: { reference: row.reference }, type: QueryTypes.SELECT, transaction }
    );
    if (items.length > 1) return { matchType: 'ambiguous', matchedId: null, expectedAmount: null };
    if (items.length === 1) {
      const item = items[0];
      const directionMatches = (row.direction === 'debit' && item.kind === 'payable')
        || (row.direction === 'credit' && item.kind === 'receivable');
      if (!directionMatches) return { matchType: 'unmatched', matchedId: null, expectedAmount: null };
      const matched = cents(item.expected_amount) === cents(row.amount);
      return {
        matchType: matched ? item.kind : 'amount_mismatch',
        matchedId: item.id,
        expectedAmount: item.expected_amount
      };
    }
    if (row.direction === 'debit') {
      const refunds = await db.query(
        `SELECT id, refund_amount AS expected_amount
         FROM sale_returns WHERE id::text = :reference`,
        { replacements: { reference: row.reference }, type: QueryTypes.SELECT, transaction }
      );
      if (refunds.length === 1) {
        const refund = refunds[0];
        return {
          matchType: cents(refund.expected_amount) === cents(row.amount) ? 'refund' : 'amount_mismatch',
          matchedId: refund.id,
          expectedAmount: refund.expected_amount
        };
      }
    }
    return { matchType: 'unmatched', matchedId: null, expectedAmount: null };
  }

  return {
    async createCashFund(input, actorId, branchIds = null) {
      const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
      if (Array.isArray(branchIds) && !branchId) throw new AppError(400, 'CASH_FUND_BRANCH_REQUIRED', 'Pilih cabang untuk dana kas kecil');
      assertBranchAccess(branchId, branchIds);
      const [row] = await db.query(
        `INSERT INTO pos_cash_funds
          (id, branch_id, code, name, fixed_float, balance, custodian_id, created_by)
         VALUES (:id, :branchId, :code, :name, :fixedFloat, :fixedFloat, :custodianId, :actorId)
         RETURNING id, branch_id AS "branchId", code, name, fixed_float AS "fixedFloat",
                   balance, custodian_id AS "custodianId", active, created_at AS "createdAt"`,
        {
          replacements: { id: randomUUID(), ...input, branchId, actorId },
          type: QueryTypes.SELECT
        }
      );
      return row;
    },

    async listCashFunds(branchIds = null) {
      return db.query(
        `SELECT id, branch_id AS "branchId", code, name, fixed_float AS "fixedFloat", balance,
                custodian_id AS "custodianId", active, updated_at AS "updatedAt"
         FROM pos_cash_funds WHERE (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
         ORDER BY branch_id NULLS FIRST, code`,
        { replacements: { branchIds: Array.isArray(branchIds) ? branchIds : null }, type: QueryTypes.SELECT }
      );
    },

    async postCashFundTransaction(input, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        await assertCashFundAccess(input.fundId, branchIds, transaction);
        const [fund] = await db.query(
          `SELECT id, fixed_float, balance, active FROM pos_cash_funds
           WHERE id = :fundId FOR UPDATE`,
          { replacements: { fundId: input.fundId }, type: QueryTypes.SELECT, transaction }
        );
        if (!fund?.active) throw new AppError(404, 'CASH_FUND_NOT_FOUND', 'Dana kas kecil aktif tidak ditemukan');
        const balanceCents = cents(fund.balance);
        const fixedCents = cents(fund.fixed_float);
        const amountCents = cents(input.amount);
        const nextBalance = input.transactionType === 'expense'
          ? balanceCents - amountCents
          : balanceCents + amountCents;
        if (input.transactionType === 'expense' && nextBalance < 0) {
          throw new AppError(409, 'CASH_FUND_INSUFFICIENT', 'Saldo kas kecil tidak mencukupi');
        }
        if (input.transactionType === 'replenish'
          && (balanceCents >= fixedCents || amountCents !== fixedCents - balanceCents)) {
          throw new AppError(409, 'CASH_FUND_IMPREST_MISMATCH', 'Pengisian kembali harus tepat sebesar pengeluaran untuk mengembalikan dana ke nilai imprest');
        }
        const nextBalanceText = amount(nextBalance);
        const [updated] = await db.query(
          `UPDATE pos_cash_funds SET balance = :balance, updated_at = now()
           WHERE id = :fundId RETURNING id`,
          { replacements: { fundId: input.fundId, balance: nextBalanceText }, type: QueryTypes.SELECT, transaction }
        );
        await db.query(
          `INSERT INTO pos_cash_fund_transactions
            (id, fund_id, transaction_type, amount, reference, description, receipt_reference, balance_after, created_by)
           VALUES (:id, :fundId, :transactionType, :amount, :reference, :description, :receiptReference, :balance, :actorId)`,
          {
            replacements: {
              id: randomUUID(), fundId: updated.id, ...input, balance: nextBalanceText, actorId
            },
            transaction
          }
        );
        return { fundId: input.fundId, transactionType: input.transactionType, amount: input.amount, balance: nextBalanceText };
      });
    },

    async listCashFundTransactions(fundId, limit = 100, branchIds = null) {
      await assertCashFundAccess(fundId, branchIds);
      return db.query(
        `SELECT id, fund_id AS "fundId", transaction_type AS "transactionType", amount,
                reference, description, receipt_reference AS "receiptReference",
                balance_after AS "balanceAfter", created_by AS "createdBy", created_at AS "createdAt"
         FROM pos_cash_fund_transactions WHERE fund_id = :fundId
         ORDER BY created_at DESC LIMIT :limit`,
        { replacements: { fundId, limit }, type: QueryTypes.SELECT }
      );
    },

    async createCashHandoff(input, actorId, branchIds = null) {
      const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
      if (!branchId) throw new AppError(400, 'CASH_HANDOFF_BRANCH_REQUIRED', 'Pilih cabang untuk serah-terima kas');
      assertBranchAccess(branchId, branchIds);
      if (input.toUserId === actorId) {
        throw new AppError(400, 'INVALID_CASH_HANDOFF', 'Uang tidak dapat diserahterimakan kepada diri sendiri');
      }
      const [handoff] = await db.query(
        `INSERT INTO pos_cash_handoffs
          (id, branch_id, from_user_id, to_user_id, safe_reference, amount, note)
         VALUES (:id, :branchId, :actorId, :toUserId, :safeReference, :amount, :note)
         RETURNING id, from_user_id AS "fromUserId", to_user_id AS "toUserId",
                   branch_id AS "branchId", safe_reference AS "safeReference", amount, status, note,
                   created_at AS "createdAt"`,
        { replacements: { id: randomUUID(), actorId, branchId, ...input }, type: QueryTypes.SELECT }
      );
      return handoff;
    },

    async listCashHandoffs({ status = 'pending', limit = 100 } = {}, branchIds = null) {
      return db.query(
        `SELECT id, branch_id AS "branchId", from_user_id AS "fromUserId", to_user_id AS "toUserId",
                safe_reference AS "safeReference", amount, status, note,
                decision_note AS "decisionNote", decided_by AS "decidedBy",
                decided_at AS "decidedAt", created_at AS "createdAt"
         FROM pos_cash_handoffs WHERE (:status = 'all' OR status = :status)
           AND (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
         ORDER BY created_at DESC LIMIT :limit`,
        { replacements: { status, limit, branchIds: Array.isArray(branchIds) ? branchIds : null }, type: QueryTypes.SELECT }
      );
    },

    async decideCashHandoff(id, { status, decisionNote, actorId, branchIds = null }) {
      if (Array.isArray(branchIds)) {
        const [current] = await db.query('SELECT branch_id AS "branchId" FROM pos_cash_handoffs WHERE id = :id', { replacements: { id }, type: QueryTypes.SELECT });
        if (!current) throw new AppError(404, 'CASH_HANDOFF_NOT_FOUND', 'Serah-terima tidak ditemukan');
        assertBranchAccess(current.branchId, branchIds);
      }
      const [handoff] = await db.query(
        `UPDATE pos_cash_handoffs SET status = :status, decision_note = :decisionNote,
           decided_by = :actorId, decided_at = now(), updated_at = now()
         WHERE id = :id AND status = 'pending' AND from_user_id <> :actorId
         RETURNING id, from_user_id AS "fromUserId", to_user_id AS "toUserId",
                   safe_reference AS "safeReference", amount, status,
                   decision_note AS "decisionNote", decided_by AS "decidedBy",
                   decided_at AS "decidedAt"`,
        { replacements: { id, status, decisionNote, actorId }, type: QueryTypes.SELECT }
      );
      if (!handoff) throw new AppError(409, 'CASH_HANDOFF_NOT_REVIEWABLE', 'Serah-terima tidak ditemukan, sudah diputuskan, atau tidak dapat disetujui sendiri');
      return handoff;
    },

    async importBankStatement({ accountLabel, statementReference, csv, actorId }) {
      const rows = parseBankCsv(csv);
      const statementHash = createHash('sha256').update(csv).digest('hex');
      return db.transaction(async (transaction) => {
        const [statement] = await db.query(
          `INSERT INTO pos_bank_statement_imports
            (id, account_label, statement_reference, statement_hash, row_count, imported_by)
           VALUES (:id, :accountLabel, :statementReference, :statementHash, :rowCount, :actorId)
           ON CONFLICT (account_label, statement_reference) DO NOTHING
           RETURNING id`,
          {
            replacements: {
              id: randomUUID(), accountLabel, statementReference, statementHash,
              rowCount: rows.length, actorId
            },
            type: QueryTypes.SELECT,
            transaction
          }
        );
        if (!statement) throw new AppError(409, 'BANK_STATEMENT_ALREADY_IMPORTED', 'Referensi mutasi bank sudah pernah diimpor');
        let matchedCount = 0;
        for (const row of rows) {
          const match = await matchBankRow(row, transaction);
          if (['sale', 'refund', 'receivable', 'payable'].includes(match.matchType)) matchedCount += 1;
          await db.query(
            `INSERT INTO pos_bank_statement_rows
              (id, import_id, row_number, transaction_date, reference, description, direction,
               amount, match_type, matched_id, expected_amount)
             VALUES (:id, :importId, :rowNumber, :transactionDate, :reference, :description,
               :direction, :amount, :matchType, :matchedId, :expectedAmount)`,
            {
              replacements: {
                id: randomUUID(), importId: statement.id, ...row, ...match
              },
              transaction
            }
          );
        }
        await db.query(
          `UPDATE pos_bank_statement_imports SET matched_count = :matchedCount,
             unmatched_count = :unmatchedCount WHERE id = :id`,
          {
            replacements: {
              id: statement.id, matchedCount, unmatchedCount: rows.length - matchedCount
            },
            transaction
          }
        );
        return { id: statement.id, accountLabel, statementReference, rowCount: rows.length, matchedCount, unmatchedCount: rows.length - matchedCount };
      });
    },

    async listBankStatements(limit = 50) {
      return db.query(
        `SELECT id, account_label AS "accountLabel", statement_reference AS "statementReference",
                row_count AS "rowCount", matched_count AS "matchedCount",
                unmatched_count AS "unmatchedCount", imported_at AS "importedAt"
         FROM pos_bank_statement_imports ORDER BY imported_at DESC LIMIT :limit`,
        { replacements: { limit }, type: QueryTypes.SELECT }
      );
    },

    async getBankStatementRows(id) {
      return db.query(
        `SELECT row_number AS "rowNumber", transaction_date AS "transactionDate", reference,
                description, direction, amount, match_type AS "matchType", matched_id AS "matchedId",
                expected_amount AS "expectedAmount"
         FROM pos_bank_statement_rows WHERE import_id = :id ORDER BY row_number`,
        { replacements: { id }, type: QueryTypes.SELECT }
      );
    },

    async createPickupSlot(input, actorId, branchIds = null) {
      const [warehouse] = await db.query('SELECT branch_id AS "branchId" FROM inventory_warehouses WHERE id = :warehouseId AND active = true', {
        replacements: { warehouseId: input.warehouseId }, type: QueryTypes.SELECT
      });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      const [slot] = await db.query(
        `INSERT INTO fulfillment_pickup_slots
          (id, warehouse_id, starts_at, ends_at, capacity, created_by)
         VALUES (:id, :warehouseId, :startsAt, :endsAt, :capacity, :actorId)
         RETURNING id, warehouse_id AS "warehouseId", starts_at AS "startsAt",
                   ends_at AS "endsAt", capacity, active`,
        { replacements: { id: randomUUID(), ...input, actorId }, type: QueryTypes.SELECT }
      );
      return slot;
    },

    async listPickupSlots({ warehouseId, from, to }, branchIds = null) {
      const [warehouse] = await db.query('SELECT branch_id AS "branchId" FROM inventory_warehouses WHERE id = :warehouseId AND active = true', {
        replacements: { warehouseId }, type: QueryTypes.SELECT
      });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      return db.query(
        `SELECT s.id, s.warehouse_id AS "warehouseId", s.starts_at AS "startsAt",
                s.ends_at AS "endsAt", s.capacity, s.active,
                COUNT(f.id)::integer AS "bookedCount",
                GREATEST(s.capacity - COUNT(f.id)::integer, 0) AS "availableCapacity"
         FROM fulfillment_pickup_slots s
         LEFT JOIN fulfillment_orders f
           ON f.pickup_slot_id = s.id AND f.status <> 'cancelled'
         WHERE s.warehouse_id = :warehouseId AND s.active = true
           AND (:from IS NULL OR s.starts_at >= :from)
           AND (:to IS NULL OR s.ends_at <= :to)
         GROUP BY s.id
         ORDER BY s.starts_at`,
        { replacements: { warehouseId, from: from ?? null, to: to ?? null }, type: QueryTypes.SELECT }
      );
    }
  };
}

export const posOperationalControlsService = createPosOperationalControlsService();
