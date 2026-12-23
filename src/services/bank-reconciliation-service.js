import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { BankReconciliationRepository } from '../repositories/bank-reconciliation-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const cents = (value) => Math.round(Number(value) * 100);
const amount = (value) => (value / 100).toFixed(2);

export function createBankReconciliationService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new BankReconciliationRepository(db);
  async function preview(input, transaction) {
    const accounts = await sqlRepository.preview({ accountId: input.accountId }, transaction);
    if (!accounts.length) {
      throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Akun bank aktif tidak ditemukan');
    }

    const usedJournalLineIds = new Set();
    const lines = [];
    for (const entry of input.lines) {
      const signedAmount = cents(entry.amount) * (entry.direction === 'in' ? 1 : -1);
      const candidates = await sqlRepository.statementAccountingJournalLines({
          accountId: input.accountId,
          transactionDate: entry.transactionDate,
          signedAmount: amount(signedAmount)
        }, transaction);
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
      return await transactionManager.run(async (transaction) => {
        const existing = await sqlRepository.save({ accountId: input.accountId, reference: input.statementReference }, transaction);
        if (existing.length) {
          throw new AppError(409, 'BANK_STATEMENT_ALREADY_IMPORTED', 'Statement ini sudah pernah diimpor untuk akun bank tersebut');
        }

        const result = await preview(input, transaction);
        const id = randomUUID();
        await sqlRepository.statementInsertAccountingBankReconciliations({
            id,
            accountId: result.accountId,
            reference: result.statementReference,
            statementDate: result.statementDate,
            lineCount: result.lines.length,
            matchedCount: result.matchedCount,
            reviewCount: result.reviewCount,
            createdBy: userId
          }, transaction);
        for (const line of result.lines) {
          await sqlRepository.statementInsertAccountingBankReconciliationLines({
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
            }, transaction);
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
    return sqlRepository.list({ limit });
  }

  async function listLines(reconciliationId) {
    const lines = await sqlRepository.listLines({ reconciliationId });
    if (!lines.length) {
      const reconciliation = await sqlRepository.statementAccountingBankReconciliations({ reconciliationId });
      if (!reconciliation.length) {
        throw new AppError(404, 'BANK_RECONCILIATION_NOT_FOUND', 'Rekonsiliasi bank tidak ditemukan');
      }
    }

    return Promise.all(lines.map(async (line) => {
      if (line.matchStatus === 'matched') return { ...line, candidates: [] };
      const signedAmount = cents(line.amount) * (line.direction === 'in' ? 1 : -1);
      const candidates = await sqlRepository.statementAccountingJournalLines2({
          accountId: line.accountId,
          signedAmount: amount(signedAmount),
          transactionDate: line.transactionDate,
          lineId: line.id,
          reconciliationId
        });
      return { ...line, candidates };
    }));
  }

  async function matchLine(reconciliationId, lineId, journalLineId, actorId) {
    return transactionManager.run(async (transaction) => {
      const [line] = await sqlRepository.matchLine({ lineId, reconciliationId }, transaction);
      if (!line) throw new AppError(404, 'BANK_RECONCILIATION_LINE_NOT_FOUND', 'Baris mutasi tidak ditemukan');
      if (line.matchStatus === 'matched') {
        throw new AppError(409, 'BANK_LINE_ALREADY_MATCHED', 'Baris mutasi sudah dicocokkan');
      }

      const signedAmount = cents(line.amount) * (line.direction === 'in' ? 1 : -1);
      const [candidate] = await sqlRepository.statementAccountingJournalLines3({
          journalLineId,
          accountId: line.accountId,
          signedAmount: amount(signedAmount),
          transactionDate: line.transactionDate,
          reconciliationId
        }, transaction);
      if (!candidate) {
        throw new AppError(409, 'INVALID_BANK_MATCH', 'Jurnal tidak cocok dengan akun, arah, nilai, atau tanggal mutasi');
      }

      await sqlRepository.statementUpdateAccountingBankReconciliationLines({ journalLineId, lineId, actorId }, transaction);
      await sqlRepository.statementUpdateAccountingBankReconciliations({ reconciliationId }, transaction);
      return { reconciliationId, lineId, journalLineId, matchStatus: 'matched' };
    });
  }

  return { preview, save, list, listLines, matchLine };
}

export const bankReconciliationService = createBankReconciliationService();
