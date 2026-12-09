import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const cents = (value) => Math.round(Number(value) * 100);
const amount = (value) => (value / 100).toFixed(2);

export function createBankReconciliationService({ db = sequelize } = {}) {
  async function preview(input, transaction) {
    const accounts = await db.query(
      `SELECT id FROM accounting_accounts WHERE id = :accountId AND active = true AND type = 'asset'`,
      { replacements: { accountId: input.accountId }, type: QueryTypes.SELECT, transaction }
    );
    if (!accounts.length) {
      throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Akun bank aktif tidak ditemukan');
    }

    const usedJournalLineIds = new Set();
    const lines = [];
    for (const entry of input.lines) {
      const signedAmount = cents(entry.amount) * (entry.direction === 'in' ? 1 : -1);
      const candidates = await db.query(`
        SELECT l.id AS "journalLineId", j.entry_date AS "entryDate", j.description,
          (l.debit - l.credit) AS "signedAmount"
        FROM accounting_journal_lines l
        JOIN accounting_journals j ON j.id = l.journal_id
        WHERE l.account_id = :accountId
          AND j.entry_date BETWEEN CAST(:transactionDate AS date) - 3
            AND CAST(:transactionDate AS date) + 3
          AND l.debit - l.credit = :signedAmount
        ORDER BY ABS(j.entry_date - CAST(:transactionDate AS date)), j.created_at
        LIMIT 20`, {
        replacements: {
          accountId: input.accountId,
          transactionDate: entry.transactionDate,
          signedAmount: amount(signedAmount)
        },
        type: QueryTypes.SELECT,
        transaction
      });
      const available = candidates.filter((candidate) => !usedJournalLineIds.has(candidate.journalLineId));
      const matched = available.length === 1 ? available[0] : null;
      if (matched) usedJournalLineIds.add(matched.journalLineId);
      lines.push({
        ...entry,
        amount: amount(cents(entry.amount)),
        journalLineId: matched?.journalLineId ?? null,
        journalDate: matched?.entryDate ?? null,
        journalDescription: matched?.description ?? null,
        matchStatus: matched ? 'matched' : available.length > 1 ? 'ambiguous' : 'unmatched'
      });
    }

    return {
      accountId: input.accountId,
      statementReference: input.statementReference,
      statementDate: input.statementDate,
      lines,
      matchedCount: lines.filter((line) => line.matchStatus === 'matched').length,
      reviewCount: lines.filter((line) => line.matchStatus !== 'matched').length
    };
  }

  async function save(input, userId) {
    try {
      return await db.transaction(async (transaction) => {
        const existing = await db.query(`
          SELECT id FROM accounting_bank_reconciliations
          WHERE account_id = :accountId AND statement_reference = :reference
          FOR UPDATE`, {
          replacements: { accountId: input.accountId, reference: input.statementReference },
          type: QueryTypes.SELECT,
          transaction
        });
        if (existing.length) {
          throw new AppError(409, 'BANK_STATEMENT_ALREADY_IMPORTED', 'Statement ini sudah pernah diimpor untuk akun bank tersebut');
        }

        const result = await preview(input, transaction);
        const id = randomUUID();
        await db.query(`
          INSERT INTO accounting_bank_reconciliations
            (id, account_id, statement_reference, statement_date, line_count, matched_count, review_count, created_by)
          VALUES (:id, :accountId, :reference, :statementDate, :lineCount, :matchedCount, :reviewCount, :createdBy)`, {
          replacements: {
            id,
            accountId: result.accountId,
            reference: result.statementReference,
            statementDate: result.statementDate,
            lineCount: result.lines.length,
            matchedCount: result.matchedCount,
            reviewCount: result.reviewCount,
            createdBy: userId
          },
          transaction
        });
        for (const line of result.lines) {
          await db.query(`
            INSERT INTO accounting_bank_reconciliation_lines
              (id, reconciliation_id, transaction_date, description, reference, direction, amount,
               journal_line_id, match_status, matched_by, matched_at)
            VALUES
              (:id, :reconciliationId, :transactionDate, :description, :reference, :direction, :amount,
               :journalLineId, :matchStatus, :matchedBy, CASE WHEN :journalLineId::uuid IS NULL THEN NULL ELSE now() END)`, {
            replacements: {
              id: randomUUID(),
              reconciliationId: id,
              transactionDate: line.transactionDate,
              description: line.description,
              reference: line.reference ?? null,
              direction: line.direction,
              amount: line.amount,
              journalLineId: line.journalLineId,
              matchStatus: line.matchStatus,
              matchedBy: line.journalLineId ? userId : null
            },
            transaction
          });
        }
        return { id, ...result, status: 'saved' };
      });
    } catch (error) {
      if (error?.original?.code === '23505') {
        throw new AppError(409, 'BANK_STATEMENT_ALREADY_IMPORTED', 'Statement ini sudah pernah diimpor untuk akun bank tersebut');
      }
      throw error;
    }
  }

  async function list(limit = 50) {
    return db.query(`
      SELECT r.id, r.account_id AS "accountId", a.code AS "accountCode", a.name AS "accountName",
        r.statement_reference AS "statementReference", r.statement_date AS "statementDate",
        r.line_count AS "lineCount", r.matched_count AS "matchedCount", r.review_count AS "reviewCount",
        r.created_at AS "createdAt"
      FROM accounting_bank_reconciliations r
      JOIN accounting_accounts a ON a.id = r.account_id
      ORDER BY r.created_at DESC
      LIMIT :limit`, {
      replacements: { limit },
      type: QueryTypes.SELECT
    });
  }

  async function listLines(reconciliationId) {
    const lines = await db.query(`
      SELECT l.id, r.account_id AS "accountId", l.transaction_date AS "transactionDate",
        l.description, l.reference, l.direction, l.amount, l.journal_line_id AS "journalLineId",
        l.match_status AS "matchStatus", l.matched_by AS "matchedBy", l.matched_at AS "matchedAt",
        j.entry_date AS "journalDate", j.description AS "journalDescription"
      FROM accounting_bank_reconciliation_lines l
      JOIN accounting_bank_reconciliations r ON r.id = l.reconciliation_id
      LEFT JOIN accounting_journal_lines jl ON jl.id = l.journal_line_id
      LEFT JOIN accounting_journals j ON j.id = jl.journal_id
      WHERE l.reconciliation_id = :reconciliationId
      ORDER BY l.transaction_date, l.created_at`, {
      replacements: { reconciliationId },
      type: QueryTypes.SELECT
    });
    if (!lines.length) {
      const reconciliation = await db.query(
        'SELECT id FROM accounting_bank_reconciliations WHERE id = :reconciliationId',
        { replacements: { reconciliationId }, type: QueryTypes.SELECT }
      );
      if (!reconciliation.length) {
        throw new AppError(404, 'BANK_RECONCILIATION_NOT_FOUND', 'Rekonsiliasi bank tidak ditemukan');
      }
    }

    return Promise.all(lines.map(async (line) => {
      if (line.matchStatus === 'matched') return { ...line, candidates: [] };
      const signedAmount = cents(line.amount) * (line.direction === 'in' ? 1 : -1);
      const candidates = await db.query(`
        SELECT jl.id AS "journalLineId", j.entry_date AS "entryDate", j.description
        FROM accounting_journal_lines jl
        JOIN accounting_journals j ON j.id = jl.journal_id
        WHERE jl.account_id = :accountId
          AND jl.debit - jl.credit = :signedAmount
          AND j.entry_date BETWEEN CAST(:transactionDate AS date) - 3
            AND CAST(:transactionDate AS date) + 3
          AND NOT EXISTS (
            SELECT 1 FROM accounting_bank_reconciliation_lines used
            WHERE used.journal_line_id = jl.id AND used.id <> :lineId
              AND used.reconciliation_id = :reconciliationId
          )
        ORDER BY ABS(j.entry_date - CAST(:transactionDate AS date)), j.created_at
        LIMIT 20`, {
        replacements: {
          accountId: line.accountId,
          signedAmount: amount(signedAmount),
          transactionDate: line.transactionDate,
          lineId: line.id,
          reconciliationId
        },
        type: QueryTypes.SELECT
      });
      return { ...line, candidates };
    }));
  }

  async function matchLine(reconciliationId, lineId, journalLineId, actorId) {
    return db.transaction(async (transaction) => {
      const [line] = await db.query(`
        SELECT l.id, l.transaction_date AS "transactionDate", l.direction, l.amount,
          l.match_status AS "matchStatus", r.account_id AS "accountId"
        FROM accounting_bank_reconciliation_lines l
        JOIN accounting_bank_reconciliations r ON r.id = l.reconciliation_id
        WHERE l.id = :lineId AND l.reconciliation_id = :reconciliationId
        FOR UPDATE OF l`, {
        replacements: { lineId, reconciliationId },
        type: QueryTypes.SELECT,
        transaction
      });
      if (!line) throw new AppError(404, 'BANK_RECONCILIATION_LINE_NOT_FOUND', 'Baris mutasi tidak ditemukan');
      if (line.matchStatus === 'matched') {
        throw new AppError(409, 'BANK_LINE_ALREADY_MATCHED', 'Baris mutasi sudah dicocokkan');
      }

      const signedAmount = cents(line.amount) * (line.direction === 'in' ? 1 : -1);
      const [candidate] = await db.query(`
        SELECT jl.id FROM accounting_journal_lines jl
        JOIN accounting_journals j ON j.id = jl.journal_id
        WHERE jl.id = :journalLineId AND jl.account_id = :accountId
          AND jl.debit - jl.credit = :signedAmount
          AND j.entry_date BETWEEN CAST(:transactionDate AS date) - 3
            AND CAST(:transactionDate AS date) + 3
          AND NOT EXISTS (
            SELECT 1 FROM accounting_bank_reconciliation_lines used
            WHERE used.journal_line_id = jl.id AND used.reconciliation_id = :reconciliationId
          )
        FOR UPDATE OF jl`, {
        replacements: {
          journalLineId,
          accountId: line.accountId,
          signedAmount: amount(signedAmount),
          transactionDate: line.transactionDate,
          reconciliationId
        },
        type: QueryTypes.SELECT,
        transaction
      });
      if (!candidate) {
        throw new AppError(409, 'INVALID_BANK_MATCH', 'Jurnal tidak cocok dengan akun, arah, nilai, atau tanggal mutasi');
      }

      await db.query(`
        UPDATE accounting_bank_reconciliation_lines
        SET journal_line_id = :journalLineId, match_status = 'matched',
            matched_by = :actorId, matched_at = now()
        WHERE id = :lineId`, {
        replacements: { journalLineId, lineId, actorId },
        transaction
      });
      await db.query(`
        UPDATE accounting_bank_reconciliations
        SET matched_count = matched_count + 1, review_count = review_count - 1
        WHERE id = :reconciliationId`, {
        replacements: { reconciliationId },
        transaction
      });
      return { reconciliationId, lineId, journalLineId, matchStatus: 'matched' };
    });
  }

  return { preview, save, list, listLines, matchLine };
}

export const bankReconciliationService = createBankReconciliationService();
