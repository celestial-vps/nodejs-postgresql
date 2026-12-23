import { AppError } from '../utils/errors.js';
import { BranchDailyCloseRepository } from '../repositories/branch-daily-close-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
import { BranchDailyCloseDataRepository } from '../repositories/branch-daily-close-data-repository.js';
const dataRepository = new BranchDailyCloseDataRepository();
const sqlRepository = new BranchDailyCloseRepository();

function assertIsoDate(date) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new AppError(400, 'BRANCH_CLOSE_DATE_INVALID', 'Tanggal tutup operasional tidak valid');
  }
}

async function requireBranch(branchId, branchIds = null) {
  if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }
  const branch = await dataRepository.requireBranchStoreBranchFindByPk(branchId);
  if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
  return branch;
}

function localDateInZone(timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

async function aggregateCloseChecks(branchId, businessDate, transaction) {
  const [sales, shifts, handoffs] = await Promise.all([
    sqlRepository.aggregateCloseChecksJsonbArrayElements({ branchId, businessDate }, transaction),
    sqlRepository.aggregateCloseChecksCashierShifts({ branchId, businessDate }, transaction),
    sqlRepository.aggregateCloseChecksPosCashHandoffs({ branchId, businessDate }, transaction)
  ]);
  return { ...sales[0], ...shifts[0], ...handoffs[0] };
}

export async function getBranchDailyClose({ branchId, date }, branchIds = null) {
  assertIsoDate(date);
  const branch = await requireBranch(branchId, branchIds);
  if (date > localDateInZone(branch.timezone)) {
    throw new AppError(400, 'BRANCH_CLOSE_FUTURE_DATE', 'Tanggal tutup tidak boleh berada di masa depan');
  }
  const [checks, closure] = await Promise.all([
    aggregateCloseChecks(branch.id, date),
    dataRepository.getBranchDailyCloseBranchDailyClosureFindOne(branch, date)
  ]);
  const discrepancy = Number(checks.cashDifference ?? 0);
  const blockers = [];
  if (Number(checks.waitingTransactions) > 0) blockers.push('Ada transaksi yang masih menunggu pembayaran');
  if (Number(checks.openShifts) > 0) blockers.push('Masih ada shift kasir yang terbuka');
  if (Number(checks.pendingHandoffs) > 0) blockers.push('Masih ada serah-terima kas yang menunggu keputusan');
  if (discrepancy !== 0) blockers.push('Terdapat selisih kas; isi alasan penutupan untuk mencatat pengecualian ini');
  return {
    branch: { id: branch.id, code: branch.code, name: branch.name },
    date,
    checks,
    blockers,
    canClose: !closure && Number(checks.waitingTransactions) === 0 && Number(checks.openShifts) === 0 &&
      Number(checks.pendingHandoffs) === 0,
    closed: closure ? {
      id: closure.id,
      status: closure.status,
      summary: closure.summary,
      closingNote: closure.closingNote,
      closedBy: closure.closedBy,
      closedAt: closure.closedAt
    } : null
  };
}

export async function closeBranchDailyOperations({ branchId, date, closingNote }, branchIds, actor) {
  assertIsoDate(date);
  const branch = await requireBranch(branchId, branchIds);
  if (date > localDateInZone(branch.timezone)) {
    throw new AppError(400, 'BRANCH_CLOSE_FUTURE_DATE', 'Tanggal tutup tidak boleh berada di masa depan');
  }
  return transactions.run(async (transaction) => {
    await dataRepository.closeBranchDailyOperationsStoreBranchFindByPk(branch, transaction);
    const existing = await dataRepository.closeBranchDailyOperationsBranchDailyClosureFindOne(branch, date, transaction);
    if (existing) throw new AppError(409, 'BRANCH_DAY_ALREADY_CLOSED', 'Operasional cabang pada tanggal ini sudah ditutup');
    const checks = await aggregateCloseChecks(branch.id, date, transaction);
    const openShifts = Number(checks.openShifts ?? 0);
    const waitingTransactions = Number(checks.waitingTransactions ?? 0);
    const pendingHandoffs = Number(checks.pendingHandoffs ?? 0);
    const cashDifference = Number(checks.cashDifference ?? 0);
    if (openShifts || waitingTransactions || pendingHandoffs) {
      throw new AppError(409, 'BRANCH_DAY_CLOSE_BLOCKED', 'Selesaikan shift, transaksi tertunda, dan serah-terima kas sebelum tutup operasional', {
        openShifts, waitingTransactions, pendingHandoffs
      });
    }
    if (cashDifference !== 0 && (closingNote?.trim().length ?? 0) < 5) {
      throw new AppError(400, 'BRANCH_CASH_DIFFERENCE_NOTE_REQUIRED', 'Catatan minimal 5 karakter wajib diisi jika terdapat selisih kas');
    }
    const closure = await dataRepository.closeBranchDailyOperationsBranchDailyClosureCreate(branch, date, checks, closingNote, actor, transaction);
    await dataRepository.closeBranchDailyOperationsAuditLogCreate(actor, branch, date, closingNote, transaction);
    return {
      branch: { id: branch.id, code: branch.code, name: branch.name },
      date,
      checks,
      blockers: [],
      canClose: false,
      closed: {
        id: closure.id,
        status: closure.status,
        summary: closure.summary,
        closingNote: closure.closingNote,
        closedBy: closure.closedBy,
        closedAt: closure.closedAt
      }
    };
  });
}
