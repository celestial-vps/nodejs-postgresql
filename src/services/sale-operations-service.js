import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createSaleOperationsService({ db = sequelize } = {}) {
  return {
    async handoffTargets(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const scopedBranchIds = branchIds === null ? null : (Array.isArray(branchIds) ? branchIds : [branchIds]);
      return db.query(`SELECT cs.id AS "shiftId",cs.user_id AS "cashierId",u.name AS "cashierName",
          w.id AS "warehouseId",w.name AS "warehouseName",b.id AS "branchId",b.name AS "branchName",cs.opened_at AS "openedAt"
        FROM cashier_shifts cs JOIN users u ON u.id=cs.user_id JOIN inventory_warehouses w ON w.id=cs.warehouse_id
        JOIN store_branches b ON b.id=w.branch_id WHERE cs.status='open'
          AND (CAST($branchIds AS uuid[]) IS NULL OR b.id=ANY(CAST($branchIds AS uuid[]))) ORDER BY b.name,w.name,u.name`, {
        bind: { branchIds: scopedBranchIds }, type: QueryTypes.SELECT
      });
    },
    async handoff({ saleId, toShiftId, actorId, reason, branchIds = null }) {
      return db.transaction(async (transaction) => {
        const [sale] = await db.query(`SELECT s.id,s.status,s.cashier_shift_id AS "fromShiftId",s.warehouse_id AS "warehouseId"
          FROM sales s WHERE s.id=:saleId FOR UPDATE`, { replacements: { saleId }, type: QueryTypes.SELECT, transaction });
        if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.status !== 'waiting') throw new AppError(409, 'SALE_NOT_OPEN', 'Hanya transaksi yang masih menunggu pembayaran dapat dipindahkan');
        if (!sale.fromShiftId) throw new AppError(409, 'SALE_SHIFT_REQUIRED', 'Transaksi harus terikat ke shift kasir asal sebelum dipindahkan');
        const [source] = await db.query(`SELECT user_id AS "userId",status FROM cashier_shifts WHERE id=:fromShiftId FOR UPDATE`, {
          replacements: { fromShiftId: sale.fromShiftId }, type: QueryTypes.SELECT, transaction
        });
        if (source?.userId !== actorId || source.status !== 'open') throw new AppError(403, 'SOURCE_CASHIER_CONFIRMATION_REQUIRED', 'Permintaan harus dibuat oleh kasir pemilik shift asal yang masih aktif');
        const [target] = await db.query(`SELECT cs.id,cs.user_id AS "userId",cs.warehouse_id AS "warehouseId",w.branch_id AS "branchId"
          FROM cashier_shifts cs JOIN inventory_warehouses w ON w.id=cs.warehouse_id
          WHERE cs.id=:toShiftId AND cs.status='open' FOR UPDATE OF cs`, { replacements: { toShiftId }, type: QueryTypes.SELECT, transaction });
        if (!target) throw new AppError(404, 'TARGET_SHIFT_NOT_OPEN', 'Shift kasir tujuan tidak aktif');
        if (sale.warehouseId !== target.warehouseId) throw new AppError(409, 'HANDOFF_BRANCH_MISMATCH', 'Transaksi hanya dapat dipindahkan ke shift pada gudang yang sama');
        if (Array.isArray(branchIds) && !branchIds.includes(target.branchId)) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.fromShiftId === target.id) throw new AppError(409, 'SAME_CASHIER_SHIFT', 'Transaksi sudah berada pada shift tujuan');
        const [handoff] = await db.query(`INSERT INTO pos_sale_handoffs (id,sale_id,from_shift_id,to_shift_id,transferred_by,reason)
          VALUES (:id,:saleId,:fromShiftId,:toShiftId,:actorId,:reason)
          RETURNING id,sale_id AS "saleId",from_shift_id AS "fromShiftId",to_shift_id AS "toShiftId",
            transferred_by AS "transferredBy",reason,status,transferred_at AS "transferredAt"`, {
          replacements: { id: randomUUID(), saleId, fromShiftId: sale.fromShiftId, toShiftId, actorId, reason }, transaction
        });
        return handoff;
      });
    },
    async decideHandoff({ handoffId, actorId, decision, decisionNote = '', branchIds = null }) {
      return db.transaction(async (transaction) => {
        const [handoff] = await db.query(`SELECT h.id,h.sale_id AS "saleId",h.from_shift_id AS "fromShiftId",h.to_shift_id AS "toShiftId",
            h.status,s.status AS "saleStatus",s.cashier_shift_id AS "currentShiftId",target.user_id AS "targetUserId",target.status AS "targetShiftStatus",w.branch_id AS "branchId"
          FROM pos_sale_handoffs h JOIN sales s ON s.id=h.sale_id
          JOIN cashier_shifts target ON target.id=h.to_shift_id
          JOIN inventory_warehouses w ON w.id=target.warehouse_id
          WHERE h.id=:handoffId FOR UPDATE OF h,s,target`, { replacements: { handoffId }, type: QueryTypes.SELECT, transaction });
        if (!handoff) throw new AppError(404, 'HANDOFF_NOT_FOUND', 'Permintaan pemindahan tidak ditemukan');
        if (handoff.status !== 'pending') throw new AppError(409, 'HANDOFF_ALREADY_DECIDED', 'Permintaan pemindahan sudah diputuskan');
        if (Array.isArray(branchIds) && !branchIds.map(String).some((id) => id.toLowerCase() === String(handoff.branchId).toLowerCase())) {
          throw new AppError(404, 'HANDOFF_NOT_FOUND', 'Permintaan pemindahan tidak ditemukan');
        }
        if (handoff.targetUserId !== actorId) throw new AppError(403, 'HANDOFF_TARGET_CONFIRMATION_REQUIRED', 'Hanya kasir tujuan yang dapat mengonfirmasi pemindahan');
        if (handoff.targetShiftStatus !== 'open') throw new AppError(409, 'TARGET_SHIFT_NOT_OPEN', 'Shift kasir tujuan sudah tidak aktif');
        if (handoff.saleStatus !== 'waiting' || handoff.currentShiftId !== handoff.fromShiftId) {
          throw new AppError(409, 'SALE_CHANGED_DURING_HANDOFF', 'Status transaksi atau shift asal berubah sebelum dikonfirmasi');
        }
        if (decision === 'accepted') {
          await db.query('UPDATE sales SET cashier_shift_id=:toShiftId,updated_at=now() WHERE id=:saleId', {
            replacements: { toShiftId: handoff.toShiftId, saleId: handoff.saleId }, transaction
          });
        }
        const [updated] = await db.query(`UPDATE pos_sale_handoffs SET status=:decision,decided_by=:actorId,decided_at=now(),decision_note=:decisionNote
          WHERE id=:handoffId RETURNING id,sale_id AS "saleId",status,decided_by AS "decidedBy",decided_at AS "decidedAt",decision_note AS "decisionNote"`, {
          replacements: { handoffId, actorId, decision, decisionNote: decisionNote || null }, type: QueryTypes.SELECT, transaction
        });
        return updated;
      });
    },
    async handoffHistory(saleId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return db.query(`SELECT h.id,h.sale_id AS "saleId",h.from_shift_id AS "fromShiftId",fu.name AS "fromCashier",
          h.to_shift_id AS "toShiftId",ts.user_id AS "toCashierId",tu.name AS "toCashier",h.transferred_by AS "transferredBy",by_user.name AS "transferredByName",
          h.reason,h.status,h.decided_by AS "decidedBy",decider.name AS "decidedByName",h.decided_at AS "decidedAt",h.decision_note AS "decisionNote",h.transferred_at AS "transferredAt"
        FROM pos_sale_handoffs h LEFT JOIN cashier_shifts fs ON fs.id=h.from_shift_id
        LEFT JOIN users fu ON fu.id=fs.user_id JOIN cashier_shifts ts ON ts.id=h.to_shift_id
        JOIN users tu ON tu.id=ts.user_id JOIN users by_user ON by_user.id=h.transferred_by LEFT JOIN users decider ON decider.id=h.decided_by
        JOIN inventory_warehouses w ON w.id=ts.warehouse_id
        WHERE h.sale_id=:saleId AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[]))
        ORDER BY h.transferred_at DESC`, { replacements: { saleId, branchIds }, type: QueryTypes.SELECT });
    },
    async pendingHandoffs(userId, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      return db.query(`SELECT h.id,h.sale_id AS "saleId",s.total,s.created_at AS "saleCreatedAt",h.reason,
          h.transferred_at AS "requestedAt",h.from_shift_id AS "fromShiftId",source_user.name AS "fromCashier",
          target.name AS "toCashier",w.name AS "warehouseName"
        FROM pos_sale_handoffs h JOIN sales s ON s.id=h.sale_id
        JOIN cashier_shifts target_shift ON target_shift.id=h.to_shift_id
        JOIN users target ON target.id=target_shift.user_id
        LEFT JOIN cashier_shifts source_shift ON source_shift.id=h.from_shift_id
        LEFT JOIN users source_user ON source_user.id=source_shift.user_id
        JOIN inventory_warehouses w ON w.id=target_shift.warehouse_id
        WHERE h.status='pending' AND target_shift.user_id=:userId
          AND (:branchIds::uuid[] IS NULL OR w.branch_id=ANY(:branchIds::uuid[]))
        ORDER BY h.transferred_at`, { replacements: { userId, branchIds }, type: QueryTypes.SELECT });
    },
    async addNote({ saleId, note, actorId }) {
      const [row] = await db.query(`INSERT INTO pos_sale_internal_notes (id,sale_id,note,created_by)
        SELECT :id,s.id,:note,:actorId FROM sales s WHERE s.id=:saleId
        RETURNING id,sale_id AS "saleId",note,created_by AS "createdBy",created_at AS "createdAt"`, {
        replacements: { id: randomUUID(), saleId, note, actorId }, type: QueryTypes.SELECT
      });
      if (!row) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
      return row;
    },
    async listNotes(saleId) {
      return db.query(`SELECT n.id,n.sale_id AS "saleId",n.note,n.created_by AS "createdBy",u.name AS "createdByName",n.created_at AS "createdAt"
        FROM pos_sale_internal_notes n JOIN users u ON u.id=n.created_by WHERE n.sale_id=:saleId ORDER BY n.created_at,n.id`, {
        replacements: { saleId }, type: QueryTypes.SELECT
      });
    }
  };
}

export const saleOperationsService = createSaleOperationsService();
