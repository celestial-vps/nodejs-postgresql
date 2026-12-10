import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AuditLog, BranchDailyClosure, StoreBranch } from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  const branch = await StoreBranch.findByPk(branchId, { attributes: ['id', 'code', 'name', 'timezone', 'active'] });
  if (!branch?.active) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
  return branch;
}

function localDateInZone(timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

async function aggregateCloseChecks(branchId, businessDate, transaction) {
  const [sales, shifts, handoffs] = await Promise.all([
    sequelize.query(
      `SELECT count(*) FILTER (WHERE s.status = 'done')::integer AS "completedTransactions",
              count(*) FILTER (WHERE s.status = 'waiting')::integer AS "waitingTransactions",
              count(*) FILTER (WHERE s.status = 'failed')::integer AS "failedTransactions",
              COALESCE(sum(s.total) FILTER (WHERE s.status = 'done'), 0)::numeric(18,2)::text AS "salesTotal",
              COALESCE(sum(CASE WHEN s.status = 'done' AND s.payment_method = 'cash' THEN s.total
                WHEN s.status = 'done' AND s.payment_method = 'mixed' THEN (
                  SELECT COALESCE(sum((tender->>'amount')::numeric), 0)
                  FROM jsonb_array_elements(s.payment_breakdown) tender
                  WHERE tender->>'method' = 'cash'
                ) ELSE 0 END), 0)::numeric(18,2)::text AS "cashSalesTotal",
              COALESCE(sum(CASE WHEN s.status <> 'done' THEN 0
                WHEN s.payment_method = 'mixed' THEN s.total - (
                  SELECT COALESCE(sum((tender->>'amount')::numeric), 0)
                  FROM jsonb_array_elements(s.payment_breakdown) tender
                  WHERE tender->>'method' = 'cash'
                )
                WHEN s.payment_method = 'cash' THEN 0 ELSE s.total END), 0)::numeric(18,2)::text AS "nonCashSalesTotal"
       FROM sales s JOIN inventory_warehouses w ON w.id = s.warehouse_id
       WHERE w.branch_id = :branchId AND s.created_at >= CAST(:businessDate AS date)
         AND s.created_at < CAST(:businessDate AS date) + INTERVAL '1 day'`,
      { replacements: { branchId, businessDate }, type: QueryTypes.SELECT, transaction }
    ),
    sequelize.query(
      `SELECT count(*) FILTER (WHERE cs.status = 'open')::integer AS "openShifts",
              count(*) FILTER (WHERE cs.status = 'closed' AND cs.opened_at >= CAST(:businessDate AS date)
                AND cs.opened_at < CAST(:businessDate AS date) + INTERVAL '1 day')::integer AS "closedShifts",
              COALESCE(sum(cs.expected_cash) FILTER (WHERE cs.status = 'closed' AND cs.opened_at >= CAST(:businessDate AS date)
                AND cs.opened_at < CAST(:businessDate AS date) + INTERVAL '1 day'), 0)::numeric(18,2)::text AS "expectedCash",
              COALESCE(sum(cs.counted_cash) FILTER (WHERE cs.status = 'closed' AND cs.opened_at >= CAST(:businessDate AS date)
                AND cs.opened_at < CAST(:businessDate AS date) + INTERVAL '1 day'), 0)::numeric(18,2)::text AS "countedCash",
              COALESCE(sum(cs.cash_difference) FILTER (WHERE cs.status = 'closed' AND cs.opened_at >= CAST(:businessDate AS date)
                AND cs.opened_at < CAST(:businessDate AS date) + INTERVAL '1 day'), 0)::numeric(18,2)::text AS "cashDifference"
       FROM cashier_shifts cs JOIN inventory_warehouses w ON w.id = cs.warehouse_id
       WHERE w.branch_id = :branchId`,
      { replacements: { branchId, businessDate }, type: QueryTypes.SELECT, transaction }
    ),
    sequelize.query(
      `SELECT count(*)::integer AS "pendingHandoffs",
              COALESCE(sum(amount), 0)::numeric(18,2)::text AS "pendingHandoffAmount"
       FROM pos_cash_handoffs WHERE branch_id = :branchId AND status = 'pending'
         AND created_at < CAST(:businessDate AS date) + INTERVAL '1 day'`,
      { replacements: { branchId, businessDate }, type: QueryTypes.SELECT, transaction }
    )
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
    BranchDailyClosure.findOne({ where: { branchId: branch.id, businessDate: date } })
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
  return sequelize.transaction(async (transaction) => {
    await StoreBranch.findByPk(branch.id, { transaction, lock: transaction.LOCK.UPDATE });
    const existing = await BranchDailyClosure.findOne({
      where: { branchId: branch.id, businessDate: date },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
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
    const closure = await BranchDailyClosure.create({
      branchId: branch.id,
      businessDate: date,
      summary: checks,
      closingNote: closingNote?.trim() || null,
      closedBy: actor.id,
      closedAt: new Date()
    }, { transaction });
    await AuditLog.create({
      userId: actor.id,
      actorRole: actor.role,
      action: 'branch.daily_closed',
      resourceType: 'branch_daily_closure',
      resourceId: `${branch.id}:${date}`,
      method: 'POST',
      path: `/api/v1/branches/${branch.id}/daily-close`,
      statusCode: 201,
      outcome: 'success',
      changedFields: ['status', 'summary', 'closingNote'],
      changeReason: closingNote?.trim() || null
    }, { transaction });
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
