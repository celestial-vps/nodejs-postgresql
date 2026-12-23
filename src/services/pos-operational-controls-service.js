import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PosOperationalControlsRepository } from '../repositories/pos-operational-controls-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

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

export function createPosOperationalControlsService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PosOperationalControlsRepository(db);
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function assertCashFundAccess(fundId, branchIds, transaction) {
    if (!Array.isArray(branchIds)) return;
    const [fund] = await sqlRepository.assertCashFundAccess({ fundId }, transaction);
    if (!fund) throw new AppError(404, 'CASH_FUND_NOT_FOUND', 'Dana kas kecil tidak ditemukan');
    assertBranchAccess(fund.branchId, branchIds);
  }

  async function matchBankRow(row, transaction) {
    if (row.direction === 'credit') {
      const sales = await sqlRepository.statementSales({ reference: row.reference }, transaction);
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
    const items = await sqlRepository.statementAccountingOpenItems({ reference: row.reference }, transaction);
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
      const refunds = await sqlRepository.statementSaleReturns({ reference: row.reference }, transaction);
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
      const [row] = await sqlRepository.createCashFund({ id: randomUUID(), ...input, branchId, actorId });
      return row;
    },

    async listCashFunds(branchIds = null) {
      return sqlRepository.listCashFunds({ branchIds: Array.isArray(branchIds) ? branchIds : null });
    },

    async postCashFundTransaction(input, actorId, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        await assertCashFundAccess(input.fundId, branchIds, transaction);
        const [fund] = await sqlRepository.postCashFundTransaction({ fundId: input.fundId }, transaction);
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
        const [updated] = await sqlRepository.statementUpdatePosCashFunds({ fundId: input.fundId, balance: nextBalanceText }, transaction);
        await sqlRepository.statementInsertPosCashFundTransactions({
              id: randomUUID(), fundId: updated.id, ...input, balance: nextBalanceText, actorId
            }, transaction);
        return { fundId: input.fundId, transactionType: input.transactionType, amount: input.amount, balance: nextBalanceText };
      });
    },

    async listCashFundTransactions(fundId, limit = 100, branchIds = null) {
      await assertCashFundAccess(fundId, branchIds);
      return sqlRepository.listCashFundTransactions({ fundId, limit });
    },

    async createCashHandoff(input, actorId, branchIds = null) {
      const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
      if (!branchId) throw new AppError(400, 'CASH_HANDOFF_BRANCH_REQUIRED', 'Pilih cabang untuk serah-terima kas');
      assertBranchAccess(branchId, branchIds);
      if (input.toUserId === actorId) {
        throw new AppError(400, 'INVALID_CASH_HANDOFF', 'Uang tidak dapat diserahterimakan kepada diri sendiri');
      }
      const [handoff] = await sqlRepository.statementInsertPosCashHandoffs({ id: randomUUID(), actorId, branchId, ...input });
      return handoff;
    },

    async listCashHandoffs({ status = 'pending', limit = 100 } = {}, branchIds = null) {
      return sqlRepository.listCashHandoffs({ status, limit, branchIds: Array.isArray(branchIds) ? branchIds : null });
    },

    async decideCashHandoff(id, { status, decisionNote, actorId, branchIds = null }) {
      if (Array.isArray(branchIds)) {
        const [current] = await sqlRepository.decideCashHandoffPosCashHandoffs({ id });
        if (!current) throw new AppError(404, 'CASH_HANDOFF_NOT_FOUND', 'Serah-terima tidak ditemukan');
        assertBranchAccess(current.branchId, branchIds);
      }
      const [handoff] = await sqlRepository.decideCashHandoffUpdatePosCashHandoffs({ id, status, decisionNote, actorId });
      if (!handoff) throw new AppError(409, 'CASH_HANDOFF_NOT_REVIEWABLE', 'Serah-terima tidak ditemukan, sudah diputuskan, atau tidak dapat disetujui sendiri');
      return handoff;
    },

    async importBankStatement({ accountLabel, statementReference, csv, actorId }) {
      const rows = parseBankCsv(csv);
      const statementHash = createHash('sha256').update(csv).digest('hex');
      return transactionManager.run(async (transaction) => {
        const [statement] = await sqlRepository.importBankStatement({
              id: randomUUID(), accountLabel, statementReference, statementHash,
              rowCount: rows.length, actorId
            }, transaction);
        if (!statement) throw new AppError(409, 'BANK_STATEMENT_ALREADY_IMPORTED', 'Referensi mutasi bank sudah pernah diimpor');
        let matchedCount = 0;
        for (const row of rows) {
          const match = await matchBankRow(row, transaction);
          if (['sale', 'refund', 'receivable', 'payable'].includes(match.matchType)) matchedCount += 1;
          await sqlRepository.statementInsertPosBankStatementRows({
                id: randomUUID(), importId: statement.id, ...row, ...match
              }, transaction);
        }
        await sqlRepository.statementUpdatePosBankStatementImports({
              id: statement.id, matchedCount, unmatchedCount: rows.length - matchedCount
            }, transaction);
        return { id: statement.id, accountLabel, statementReference, rowCount: rows.length, matchedCount, unmatchedCount: rows.length - matchedCount };
      });
    },

    async listBankStatements(limit = 50) {
      return sqlRepository.listBankStatements({ limit });
    },

    async getBankStatementRows(id) {
      return sqlRepository.getBankStatementRows({ id });
    },

    async createPickupSlot(input, actorId, branchIds = null) {
      const [warehouse] = await sqlRepository.createPickupSlotInventoryWarehouses({ warehouseId: input.warehouseId });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      const [slot] = await sqlRepository.createPickupSlotInsertFulfillmentPickupSlots({ id: randomUUID(), ...input, actorId });
      return slot;
    },

    async listPickupSlots({ warehouseId, from, to }, branchIds = null) {
      const [warehouse] = await sqlRepository.listPickupSlotsInventoryWarehouses({ warehouseId });
      if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      assertBranchAccess(warehouse.branchId, branchIds);
      return sqlRepository.listPickupSlotsFulfillmentPickupSlots({ warehouseId, from: from ?? null, to: to ?? null });
    }
  };
}

export const posOperationalControlsService = createPosOperationalControlsService();
