import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PosProductivityRepository } from '../repositories/pos-productivity-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';


function assertBranchAccess(branchId, branchIds) {
  if (branchId && Array.isArray(branchIds) && !branchIds.includes(branchId)) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }
}

function normalizeShares(allocations) {
  const total = allocations.reduce((sum, item) => sum + Number(item.sharePercent), 0);
  const distinctUsers = new Set(allocations.map((item) => item.userId));
  if (distinctUsers.size !== allocations.length || allocations.some((item) => !Number.isFinite(Number(item.sharePercent)))
    || Math.abs(total - 100) > 0.0001) {
    throw new AppError(400, 'INVALID_COMMISSION_SHARES', 'Pembagian kredit staf harus berjumlah tepat 100%');
  }
}

export function createPosProductivityService({ db } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PosProductivityRepository(db);
  return {
    async listTargets({ branchId, from, to, branchIds }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listTargets({ branchId: branchId ?? null, from: from ?? null, to: to ?? null, branchIds: branchIds ?? null });
    },

    async saveTargets({ branchId, targetDate, hours, branchIds }, actorId) {
      assertBranchAccess(branchId, branchIds);
      return transactionManager.run(async (transaction) => {
        const saved = [];
        for (const hour of hours) {
          const [row] = await sqlRepository.statementInsertPosSalesTargets({ id: randomUUID(), branchId, targetDate, ...hour, actorId }, transaction);
          saved.push(row);
        }
        return saved;
      });
    },

    async listCommissionRules({ branchId, branchIds }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listCommissionRules({ branchId: branchId ?? null, branchIds: branchIds ?? null });
    },

    async createCommissionRule(input, actorId, branchIds) {
      if (input.branchId) assertBranchAccess(input.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Aturan komisi global hanya dapat dibuat oleh akun tanpa pembatasan cabang');
      }
      const [row] = await sqlRepository.createCommissionRule({ id: randomUUID(), ...input, branchId: input.branchId ?? null, effectiveTo: input.effectiveTo ?? null, actorId });
      return row;
    },

    async calculateCommission({ saleId, allocations, branchIds }, actorId) {
      normalizeShares(allocations);
      return transactionManager.run(async (transaction) => {
        const [sale] = await sqlRepository.calculateCommissionSales({ saleId }, transaction);
        if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.status !== 'done') throw new AppError(409, 'SALE_NOT_COMPLETED', 'Komisi hanya dapat dihitung untuk penjualan selesai');
        assertBranchAccess(sale.branchId, branchIds);
        const [rule] = await sqlRepository.calculateCommissionPosCommissionRules({ branchId: sale.branchId, saleDate: sale.createdAt }, transaction);
        if (!rule) throw new AppError(409, 'COMMISSION_RULE_NOT_FOUND', 'Tidak ada aturan komisi aktif untuk transaksi ini');
        const [existing] = await sqlRepository.calculateCommissionPosCommissionCredits({ ruleId: rule.id, saleId }, transaction);
        if (existing) {
          return sqlRepository.statementPosCommissionCredits({ ruleId: rule.id, saleId }, transaction);
        }
        const userIds = allocations.map((allocation) => allocation.userId);
        const activeUsers = await sqlRepository.statementUsers({ userIds }, transaction);
        if (activeUsers.length !== userIds.length) {
          throw new AppError(400, 'INVALID_COMMISSION_STAFF', 'Semua staf penerima kredit harus aktif');
        }
        const saleCents = Math.round(Number(sale.total) * 100);
        const commissionCents = Math.round(saleCents * Number(rule.ratePercent) / 100);
        const records = [];
        let creditedCents = 0;
        for (let index = 0; index < allocations.length; index += 1) {
          const allocation = allocations[index];
          const cents = index === allocations.length - 1
            ? commissionCents - creditedCents
            : Math.round(commissionCents * Number(allocation.sharePercent) / 100);
          creditedCents += cents;
          const [record] = await sqlRepository.statementInsertPosCommissionCredits({
            id: randomUUID(), ruleId: rule.id, saleId, userId: allocation.userId,
            saleAmount: (saleCents / 100).toFixed(2), sharePercent: allocation.sharePercent,
            commissionAmount: (cents / 100).toFixed(2), actorId
          }, transaction);
          records.push(record);
        }
        return records;
      });
    },

    async listCommissionCredits({ userId, from, to, branchIds }) {
      return sqlRepository.listCommissionCredits({ userId: userId ?? null, from: from ?? null, to: to ?? null, branchIds: branchIds ?? null });
    },

    async createLogbookEntry(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.registerId) {
        const [register] = await sqlRepository.statementPosRegisters({ registerId: input.registerId, branchId: input.branchId });
        if (!register) throw new AppError(400, 'REGISTER_BRANCH_MISMATCH', 'Register aktif tidak ditemukan pada cabang yang dipilih');
      }
      const [row] = await sqlRepository.statementInsertPosRegisterLogbook({ id: randomUUID(), ...input, registerId: input.registerId ?? null, reference: input.reference || null, actorId });
      return row;
    },

    async listLogbook({ branchId, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listLogbook({ branchId: branchId ?? null, branchIds: branchIds ?? null, limit });
    },

    async createReviewTask(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.subjectUserId === actorId) throw new AppError(400, 'SELF_REVIEW_NOT_ALLOWED', 'Tidak dapat membuat tugas peninjauan terhadap diri sendiri');
      const [row] = await sqlRepository.createReviewTask({ id: randomUUID(), ...input, details: input.details || null, subjectUserId: input.subjectUserId || null,
        assignedTo: input.assignedTo || null, dueAt: input.dueAt || null, actorId });
      return row;
    },

    async listReviewTasks({ branchId, branchIds, status, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listReviewTasks({ branchId: branchId ?? null, branchIds: branchIds ?? null, status: status ?? null, limit });
    },

    async decideReviewTask(id, { status, decisionNote }, actorId, branchIds) {
      const [row] = await sqlRepository.decideReviewTask({ id, status, decisionNote, actorId, branchIds: branchIds ?? null });
      if (!row) throw new AppError(409, 'REVIEW_TASK_NOT_ACTIONABLE', 'Tugas tidak ditemukan atau tidak dapat ditinjau sendiri');
      return row;
    },

    async createCoaching(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.cashierId === actorId) throw new AppError(400, 'SELF_COACHING_NOT_ALLOWED', 'Catatan coaching harus ditujukan kepada staf lain');
      const [row] = await sqlRepository.createCoaching({ id: randomUUID(), ...input, followUpAt: input.followUpAt || null, actorId });
      return row;
    },

    async listPrivateCoaching({ actorId, role, cashierId, branchIds, limit = 100 }) {
      const mayViewAll = role === 'admin';
      const [rows,] = await Promise.all([
        sqlRepository.listPrivateCoaching({ actorId, cashierId: cashierId ?? null, branchIds: branchIds ?? null, limit, isAdmin: mayViewAll })
      ]);
      return rows;
    },

    async saveProcedureTemplate(input, actorId, branchIds, id = null) {
      if (input.branchId) assertBranchAccess(input.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template global hanya dapat dikelola oleh akun tanpa pembatasan cabang');
      }
      if (id) {
        const [row] = await sqlRepository.statementUpdatePosStoreProcedureTemplates({ id, ...input, branchId: input.branchId ?? null, steps: JSON.stringify(input.steps), actorId, branchIds: branchIds ?? null });
        if (!row) throw new AppError(404, 'PROCEDURE_TEMPLATE_NOT_FOUND', 'Template prosedur tidak ditemukan');
        return row;
      }
      const [row] = await sqlRepository.statementInsertPosStoreProcedureTemplates({ id: randomUUID(), ...input, branchId: input.branchId ?? null, steps: JSON.stringify(input.steps), actorId });
      return row;
    },

    async listProcedureTemplates({ branchId, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listProcedureTemplates({ branchId: branchId ?? null, branchIds: branchIds ?? null, limit });
    },

    async sampleCheckoutAudits({ branchId, branchIds, from, to, samplingRate, limit = 20 }, actorId) {
      assertBranchAccess(branchId, branchIds);
      return transactionManager.run(async (transaction) => {
        const candidates = await sqlRepository.sampleCheckoutAudits({ branchId, from, to, samplingRate, limit }, transaction);
        const sampled = [];
        for (const sale of candidates) {
          const [row] = await sqlRepository.statementInsertPosCheckoutComplianceAudits({ id: randomUUID(), ...sale, samplingRate, actorId }, transaction);
          if (row) sampled.push(row);
        }
        return sampled;
      });
    },

    async listCheckoutAudits({ branchId, branchIds, status, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listCheckoutAudits({ branchId: branchId ?? null, branchIds: branchIds ?? null, status: status ?? null, limit });
    },

    async reviewCheckoutAudit(id, { status, checklist, findings }, actorId, branchIds) {
      if (status === 'passed' && checklist.some((item) => !item.passed)) {
        throw new AppError(400, 'CHECKLIST_STATUS_MISMATCH', 'Audit lulus tidak dapat memiliki butir checklist yang gagal');
      }
      if (status === 'failed' && checklist.every((item) => item.passed)) {
        throw new AppError(400, 'CHECKLIST_STATUS_MISMATCH', 'Audit gagal harus memiliki setidaknya satu butir checklist yang gagal');
      }
      const [row] = await sqlRepository.reviewCheckoutAudit({ id, status, checklist: JSON.stringify(checklist), findings: findings || null, actorId, branchIds: branchIds ?? null });
      if (!row) throw new AppError(409, 'CHECKOUT_AUDIT_NOT_REVIEWABLE', 'Audit tidak ditemukan atau sudah ditinjau');
      return row;
    },

    async saveReviewSchedule(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      const [row] = await sqlRepository.saveReviewSchedule({ id: randomUUID(), ...input, notes: input.notes || null, actorId });
      return row;
    },

    async listReviewSchedules({ branchId, branchIds, from, to, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listReviewSchedules({ branchId: branchId ?? null, branchIds: branchIds ?? null, from: from ?? null, to: to ?? null, limit });
    },

    async listShiftChecklistTemplates({ branchId, phase, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.listShiftChecklistTemplates({ branchId: branchId ?? null, branchIds: branchIds ?? null, phase: phase ?? null, limit });
    },

    async saveShiftChecklistTemplate(input, actorId, branchIds, id = null) {
      const branchId = input.branchId ?? null;
      if (branchId) assertBranchAccess(branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template checklist global hanya dapat dikelola akun tanpa pembatasan cabang');
      }
      if (!input.active) {
        if (!id) throw new AppError(400, 'CHECKLIST_TEMPLATE_MUST_START_ACTIVE', 'Template baru harus dibuat aktif');
        return this.deactivateShiftChecklistTemplate(id, branchIds);
      }

      return transactionManager.run(async (transaction) => {
        let version = 1;
        let effectiveFrom = new Date();
        if (id) {
          const [current] = await sqlRepository.statementPosShiftChecklistTemplates({ id }, transaction);
          if (!current) throw new AppError(404, 'SHIFT_CHECKLIST_TEMPLATE_NOT_FOUND', 'Template checklist tidak ditemukan');
          if (current.branchId) assertBranchAccess(current.branchId, branchIds);
          else if (Array.isArray(branchIds)) {
            throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template checklist global tidak dapat diedit dari cakupan cabang');
          }
          if (!current.active) throw new AppError(409, 'SHIFT_CHECKLIST_TEMPLATE_INACTIVE', 'Template lama sudah tidak aktif');
          if (current.branchId !== branchId || current.phase !== input.phase || current.code !== input.code) {
            throw new AppError(400, 'SHIFT_CHECKLIST_TEMPLATE_IDENTITY_IMMUTABLE', 'Cabang, fase, dan kode template tidak dapat diubah; buat template baru');
          }
          const [closedVersion] = await sqlRepository.statementUpdatePosShiftChecklistTemplates({ id }, transaction);
          version = Number(current.version) + 1;
          effectiveFrom = closedVersion.effectiveTo;
        } else {
          const [duplicate] = await sqlRepository.statementPosShiftChecklistTemplates2({ phase: input.phase, code: input.code, branchId }, transaction);
          if (duplicate) throw new AppError(409, 'SHIFT_CHECKLIST_TEMPLATE_EXISTS', 'Template aktif dengan kode dan cabang tersebut sudah ada');
        }

        const [row] = await sqlRepository.statementInsertPosShiftChecklistTemplates({
          id: randomUUID(), branchId, phase: input.phase, code: input.code, title: input.title,
          version, items: JSON.stringify(input.items), effectiveFrom, actorId
        }, transaction);
        return row;
      });
    },

    async deactivateShiftChecklistTemplate(id, branchIds) {
      const [row] = await sqlRepository.deactivateShiftChecklistTemplate({ id, branchIds: branchIds ?? null });
      if (!row) throw new AppError(404, 'SHIFT_CHECKLIST_TEMPLATE_NOT_FOUND', 'Template aktif tidak ditemukan pada cakupan cabang');
      if (row.branchId) assertBranchAccess(row.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template checklist global tidak dapat diubah dari cakupan cabang');
      }
      return row;
    },

    async completeShiftChecklist({ shiftId, templateId, items, branchIds, actorId, canManage = false }) {
      return transactionManager.run(async (transaction) => {
        const [shift] = await sqlRepository.completeShiftChecklist({ shiftId }, transaction);
        if (!shift) throw new AppError(404, 'CASHIER_SHIFT_NOT_FOUND', 'Shift kasir tidak ditemukan');
        if (!shift.branchId) throw new AppError(409, 'SHIFT_BRANCH_REQUIRED', 'Shift kasir tidak memiliki cabang yang dapat diaudit');
        assertBranchAccess(shift.branchId, branchIds);
        if (shift.userId !== actorId && !canManage) {
          throw new AppError(403, 'SHIFT_CHECKLIST_ACCESS_DENIED', 'Checklist hanya dapat dicatat oleh kasir pemilik shift atau supervisor');
        }

        const [template] = await sqlRepository.statementPosShiftChecklistTemplates3({ templateId, branchId: shift.branchId }, transaction);
        if (!template) throw new AppError(404, 'SHIFT_CHECKLIST_TEMPLATE_NOT_FOUND', 'Template checklist aktif tidak ditemukan untuk cabang shift');
        const expectedItems = Array.isArray(template.items) ? template.items : JSON.parse(template.items);
        const expectedKeys = new Set(expectedItems.map((item) => item.key));
        const submittedKeys = new Set(items.map((item) => item.itemKey));
        if (expectedKeys.size !== submittedKeys.size || [...expectedKeys].some((key) => !submittedKeys.has(key))) {
          throw new AppError(400, 'SHIFT_CHECKLIST_ITEMS_MISMATCH', 'Semua item template harus dicatat tepat satu kali');
        }

        const saved = [];
        for (const item of items) {
          const definition = expectedItems.find((expected) => expected.key === item.itemKey);
          const [row] = await sqlRepository.statementInsertPosShiftChecklistCompletions({
            id: randomUUID(), shiftId, branchId: shift.branchId, templateId, templateVersion: template.version,
            phase: template.phase, itemKey: item.itemKey, itemLabel: definition.label,
            isRequired: definition.required !== false, completed: item.completed, note: item.note || null,
            actorId, completedBy: item.completed ? actorId : null
          }, transaction);
          saved.push(row);
        }
        return {
          shiftId,
          branchId: shift.branchId,
          templateId,
          templateVersion: template.version,
          phase: template.phase,
          completedItems: saved.filter((item) => item.completed).length,
          totalItems: saved.length,
          items: saved
        };
      });
    },

    async getShiftChecklistCompliance({ branchId, phase, from, to, branchIds }) {
      assertBranchAccess(branchId, branchIds);
      return sqlRepository.getShiftChecklistCompliance({ branchId: branchId ?? null, branchIds: branchIds ?? null, phase: phase ?? null, from, to });
    },

    async saveTrainingGate(input, actorId) {
      const [row] = await sqlRepository.saveTrainingGate({ ...input, actorId });
      return row;
    },

    async listTrainingGates() {
      return sqlRepository.listTrainingGates();
    },

    async recordTrainingCompletion(input, actorId) {
      const [row] = await sqlRepository.recordTrainingCompletion({ id: randomUUID(), ...input, expiresAt: input.expiresAt || null, note: input.note || null, actorId });
      return row;
    },

    async listTrainingCompletions({ userId, limit = 100 }) {
      return sqlRepository.listTrainingCompletions({ userId: userId ?? null, limit });
    },

    async assertPermissionTrained(userId, permissionKey) {
      const [row] = await sqlRepository.assertPermissionTrained({ userId, permissionKey });
      if (row && !row.completed) {
        throw new AppError(403, 'POS_TRAINING_REQUIRED', `Selesaikan pelatihan "${row.title}" untuk menggunakan izin ${permissionKey}`);
      }
      return { permissionKey, required: Boolean(row), completed: row ? Boolean(row.completed) : true, trainingKey: row?.trainingKey ?? null };
    }
  };
}

export const posProductivityService = createPosProductivityService();
