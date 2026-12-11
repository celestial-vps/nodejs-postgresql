import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const select = (db, sql, replacements = {}, transaction) => {
  const normalizedReplacements = Array.isArray(replacements.branchIds)
    ? { ...replacements, branchIds: `{${replacements.branchIds.join(',')}}` }
    : replacements;
  return db.query(sql, {
    replacements: normalizedReplacements,
    type: QueryTypes.SELECT,
    ...(transaction ? { transaction } : {})
  });
};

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

export function createPosProductivityService({ db = sequelize } = {}) {
  return {
    async listTargets({ branchId, from, to, branchIds }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        WITH hourly_sales AS (
          SELECT w.branch_id AS branch_id, timezone(b.timezone, s.created_at)::date AS target_date,
                 extract(hour FROM timezone(b.timezone, s.created_at))::integer AS hour_of_day,
                 sum(s.total)::numeric(14,2) AS actual_amount
          FROM sales s
          JOIN inventory_warehouses w ON w.id = s.warehouse_id
          JOIN store_branches b ON b.id = w.branch_id
          WHERE s.status = 'done'
            AND (:branchId::uuid IS NULL OR w.branch_id = :branchId)
            AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
            AND (:from::date IS NULL OR timezone(b.timezone, s.created_at)::date >= :from)
            AND (:to::date IS NULL OR timezone(b.timezone, s.created_at)::date <= :to)
          GROUP BY w.branch_id, target_date, hour_of_day
        )
        SELECT t.id, t.branch_id AS "branchId", b.name AS "branchName",
               t.target_date AS "targetDate", t.hour_of_day AS "hourOfDay",
               t.target_amount AS "targetAmount", COALESCE(s.actual_amount, 0)::numeric(14,2) AS "actualAmount",
               CASE WHEN t.target_amount = 0 THEN NULL
                    ELSE round(COALESCE(s.actual_amount, 0) * 100 / t.target_amount, 2) END AS "attainmentPercent"
        FROM pos_sales_targets t
        JOIN store_branches b ON b.id = t.branch_id
        LEFT JOIN hourly_sales s ON s.branch_id = t.branch_id AND s.target_date = t.target_date
                                  AND s.hour_of_day = t.hour_of_day
        WHERE (:branchId::uuid IS NULL OR t.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR t.branch_id = ANY(:branchIds::uuid[]))
          AND (:from::date IS NULL OR t.target_date >= :from)
          AND (:to::date IS NULL OR t.target_date <= :to)
        ORDER BY t.target_date DESC, t.hour_of_day, b.name`,
      { branchId: branchId ?? null, from: from ?? null, to: to ?? null, branchIds: branchIds ?? null });
    },

    async saveTargets({ branchId, targetDate, hours, branchIds }, actorId) {
      assertBranchAccess(branchId, branchIds);
      return db.transaction(async (transaction) => {
        const saved = [];
        for (const hour of hours) {
          const [row] = await select(db, `
            INSERT INTO pos_sales_targets(id, branch_id, target_date, hour_of_day, target_amount, created_by)
            VALUES(:id, :branchId, :targetDate, :hourOfDay, :targetAmount, :actorId)
            ON CONFLICT(branch_id, target_date, hour_of_day)
            DO UPDATE SET target_amount = EXCLUDED.target_amount, updated_at = now()
            RETURNING id, branch_id AS "branchId", target_date AS "targetDate",
                      hour_of_day AS "hourOfDay", target_amount AS "targetAmount"`,
          { id: randomUUID(), branchId, targetDate, ...hour, actorId }, transaction);
          saved.push(row);
        }
        return saved;
      });
    },

    async listCommissionRules({ branchId, branchIds }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT r.id, r.name, r.branch_id AS "branchId", r.rate_percent AS "ratePercent",
               r.effective_from AS "effectiveFrom", r.effective_to AS "effectiveTo", r.active,
               r.created_at AS "createdAt"
        FROM pos_commission_rules r
        WHERE (:branchId::uuid IS NULL OR r.branch_id IS NULL OR r.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR r.branch_id IS NULL OR r.branch_id = ANY(:branchIds::uuid[]))
        ORDER BY r.active DESC, r.branch_id NULLS FIRST, r.effective_from DESC`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null });
    },

    async createCommissionRule(input, actorId, branchIds) {
      if (input.branchId) assertBranchAccess(input.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Aturan komisi global hanya dapat dibuat oleh akun tanpa pembatasan cabang');
      }
      const [row] = await select(db, `
        INSERT INTO pos_commission_rules(id, name, branch_id, rate_percent, effective_from, effective_to, active, created_by)
        VALUES(:id, :name, :branchId, :ratePercent, :effectiveFrom, :effectiveTo, :active, :actorId)
        RETURNING id, name, branch_id AS "branchId", rate_percent AS "ratePercent",
                  effective_from AS "effectiveFrom", effective_to AS "effectiveTo", active`,
      { id: randomUUID(), ...input, branchId: input.branchId ?? null, effectiveTo: input.effectiveTo ?? null, actorId });
      return row;
    },

    async calculateCommission({ saleId, allocations, branchIds }, actorId) {
      normalizeShares(allocations);
      return db.transaction(async (transaction) => {
        const [sale] = await select(db, `
          SELECT s.id, s.total, s.status, s.created_at AS "createdAt", w.branch_id AS "branchId"
          FROM sales s JOIN inventory_warehouses w ON w.id = s.warehouse_id
          WHERE s.id = :saleId FOR UPDATE OF s`,
        { saleId }, transaction);
        if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        if (sale.status !== 'done') throw new AppError(409, 'SALE_NOT_COMPLETED', 'Komisi hanya dapat dihitung untuk penjualan selesai');
        assertBranchAccess(sale.branchId, branchIds);
        const [rule] = await select(db, `
          SELECT id, rate_percent AS "ratePercent"
          FROM pos_commission_rules
          WHERE active = true AND (branch_id IS NULL OR branch_id = :branchId)
            AND effective_from <= :saleDate::date
            AND (effective_to IS NULL OR effective_to >= :saleDate::date)
          ORDER BY (branch_id IS NOT NULL) DESC, effective_from DESC
          LIMIT 1`,
        { branchId: sale.branchId, saleDate: sale.createdAt }, transaction);
        if (!rule) throw new AppError(409, 'COMMISSION_RULE_NOT_FOUND', 'Tidak ada aturan komisi aktif untuk transaksi ini');
        const [existing] = await select(db, `
          SELECT id FROM pos_commission_credits WHERE rule_id = :ruleId AND sale_id = :saleId LIMIT 1`,
        { ruleId: rule.id, saleId }, transaction);
        if (existing) {
          return select(db, `
            SELECT c.id, c.rule_id AS "ruleId", c.sale_id AS "saleId", c.user_id AS "userId",
                   c.sale_amount AS "saleAmount", c.share_percent AS "sharePercent",
                   c.commission_amount AS "commissionAmount", c.calculated_at AS "calculatedAt"
            FROM pos_commission_credits c WHERE c.rule_id = :ruleId AND c.sale_id = :saleId
            ORDER BY c.user_id`,
          { ruleId: rule.id, saleId }, transaction);
        }
        const userIds = allocations.map((allocation) => allocation.userId);
        const activeUsers = await select(db, `
          SELECT id FROM users WHERE id = ANY(:userIds::uuid[]) AND active = true`,
        { userIds }, transaction);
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
          const [record] = await select(db, `
            INSERT INTO pos_commission_credits
              (id, rule_id, sale_id, user_id, sale_amount, share_percent, commission_amount, calculated_by)
            VALUES(:id, :ruleId, :saleId, :userId, :saleAmount, :sharePercent, :commissionAmount, :actorId)
            RETURNING id, rule_id AS "ruleId", sale_id AS "saleId", user_id AS "userId",
                      sale_amount AS "saleAmount", share_percent AS "sharePercent",
                      commission_amount AS "commissionAmount", calculated_at AS "calculatedAt"`,
          {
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
      return select(db, `
        SELECT c.id, c.rule_id AS "ruleId", r.name AS "ruleName", c.sale_id AS "saleId",
               c.user_id AS "userId", u.name AS "staffName", c.sale_amount AS "saleAmount",
               c.share_percent AS "sharePercent", c.commission_amount AS "commissionAmount",
               c.calculated_at AS "calculatedAt", w.branch_id AS "branchId"
        FROM pos_commission_credits c
        JOIN pos_commission_rules r ON r.id = c.rule_id
        JOIN users u ON u.id = c.user_id
        JOIN sales s ON s.id = c.sale_id
        LEFT JOIN inventory_warehouses w ON w.id = s.warehouse_id
        WHERE (:userId::uuid IS NULL OR c.user_id = :userId)
          AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
          AND (:from::date IS NULL OR c.calculated_at::date >= :from)
          AND (:to::date IS NULL OR c.calculated_at::date <= :to)
        ORDER BY c.calculated_at DESC LIMIT 200`,
      { userId: userId ?? null, from: from ?? null, to: to ?? null, branchIds: branchIds ?? null });
    },

    async createLogbookEntry(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.registerId) {
        const [register] = await select(db, `
          SELECT id FROM pos_registers WHERE id = :registerId AND branch_id = :branchId AND active = true`,
        { registerId: input.registerId, branchId: input.branchId });
        if (!register) throw new AppError(400, 'REGISTER_BRANCH_MISMATCH', 'Register aktif tidak ditemukan pada cabang yang dipilih');
      }
      const [row] = await select(db, `
        INSERT INTO pos_register_logbook(id, branch_id, register_id, entry_type, severity, note, reference, created_by)
        VALUES(:id, :branchId, :registerId, :entryType, :severity, :note, :reference, :actorId)
        RETURNING id, branch_id AS "branchId", register_id AS "registerId", entry_type AS "entryType",
                  severity, note, reference, created_by AS "createdBy", created_at AS "createdAt"`,
      { id: randomUUID(), ...input, registerId: input.registerId ?? null, reference: input.reference || null, actorId });
      return row;
    },

    async listLogbook({ branchId, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT l.id, l.branch_id AS "branchId", b.name AS "branchName", l.register_id AS "registerId",
               r.name AS "registerName", l.entry_type AS "entryType", l.severity, l.note, l.reference,
               l.created_by AS "createdBy", u.name AS "createdByName", l.created_at AS "createdAt"
        FROM pos_register_logbook l JOIN store_branches b ON b.id = l.branch_id
        LEFT JOIN pos_registers r ON r.id = l.register_id LEFT JOIN users u ON u.id = l.created_by
        WHERE (:branchId::uuid IS NULL OR l.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR l.branch_id = ANY(:branchIds::uuid[]))
        ORDER BY l.created_at DESC LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, limit });
    },

    async createReviewTask(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.subjectUserId === actorId) throw new AppError(400, 'SELF_REVIEW_NOT_ALLOWED', 'Tidak dapat membuat tugas peninjauan terhadap diri sendiri');
      const [row] = await select(db, `
        INSERT INTO pos_supervisor_review_tasks
          (id, branch_id, task_type, title, details, subject_user_id, assigned_to, due_at, created_by)
        VALUES(:id, :branchId, :taskType, :title, :details, :subjectUserId, :assignedTo, :dueAt, :actorId)
        RETURNING id, branch_id AS "branchId", task_type AS "taskType", title, details,
                  subject_user_id AS "subjectUserId", assigned_to AS "assignedTo", due_at AS "dueAt",
                  status, created_by AS "createdBy", created_at AS "createdAt"`,
      { id: randomUUID(), ...input, details: input.details || null, subjectUserId: input.subjectUserId || null,
        assignedTo: input.assignedTo || null, dueAt: input.dueAt || null, actorId });
      return row;
    },

    async listReviewTasks({ branchId, branchIds, status, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT t.id, t.branch_id AS "branchId", b.name AS "branchName", t.task_type AS "taskType",
               t.title, t.details, t.subject_user_id AS "subjectUserId", subject.name AS "subjectName",
               t.assigned_to AS "assignedTo", assignee.name AS "assigneeName", t.due_at AS "dueAt",
               t.status, t.decision_note AS "decisionNote", t.created_by AS "createdBy",
               t.created_at AS "createdAt", t.decided_at AS "decidedAt"
        FROM pos_supervisor_review_tasks t JOIN store_branches b ON b.id = t.branch_id
        LEFT JOIN users subject ON subject.id = t.subject_user_id
        LEFT JOIN users assignee ON assignee.id = t.assigned_to
        WHERE (:branchId::uuid IS NULL OR t.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR t.branch_id = ANY(:branchIds::uuid[]))
          AND (:status::varchar IS NULL OR t.status = :status)
        ORDER BY t.due_at NULLS LAST, t.created_at DESC LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, status: status ?? null, limit });
    },

    async decideReviewTask(id, { status, decisionNote }, actorId, branchIds) {
      const [row] = await select(db, `
        UPDATE pos_supervisor_review_tasks SET status = :status, decision_note = :decisionNote,
          decided_by = :actorId, decided_at = now(), updated_at = now()
        WHERE id = :id AND status IN ('open', 'in_review') AND created_by IS DISTINCT FROM :actorId
          AND subject_user_id IS DISTINCT FROM :actorId
          AND (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
        RETURNING id, status, decision_note AS "decisionNote", decided_by AS "decidedBy",
                  decided_at AS "decidedAt"`,
      { id, status, decisionNote, actorId, branchIds: branchIds ?? null });
      if (!row) throw new AppError(409, 'REVIEW_TASK_NOT_ACTIONABLE', 'Tugas tidak ditemukan atau tidak dapat ditinjau sendiri');
      return row;
    },

    async createCoaching(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      if (input.cashierId === actorId) throw new AppError(400, 'SELF_COACHING_NOT_ALLOWED', 'Catatan coaching harus ditujukan kepada staf lain');
      const [row] = await select(db, `
        INSERT INTO pos_cashier_coaching(id, branch_id, cashier_id, author_id, subject, private_note, follow_up_at)
        VALUES(:id, :branchId, :cashierId, :actorId, :subject, :privateNote, :followUpAt)
        RETURNING id, branch_id AS "branchId", cashier_id AS "cashierId", author_id AS "authorId",
                  subject, private_note AS "privateNote", follow_up_at AS "followUpAt", created_at AS "createdAt"`,
      { id: randomUUID(), ...input, followUpAt: input.followUpAt || null, actorId });
      return row;
    },

    async listPrivateCoaching({ actorId, role, cashierId, branchIds, limit = 100 }) {
      const mayViewAll = role === 'admin';
      const [rows,] = await Promise.all([
        select(db, `
          SELECT c.id, c.branch_id AS "branchId", c.cashier_id AS "cashierId", cashier.name AS "cashierName",
                 c.author_id AS "authorId", c.subject, c.private_note AS "privateNote",
                 c.follow_up_at AS "followUpAt", c.created_at AS "createdAt"
          FROM pos_cashier_coaching c JOIN users cashier ON cashier.id = c.cashier_id
          WHERE (:branchIds::uuid[] IS NULL OR c.branch_id = ANY(:branchIds::uuid[]))
            AND (:cashierId::uuid IS NULL OR c.cashier_id = :cashierId)
            AND (:isAdmin::boolean = true OR c.cashier_id = :actorId OR c.author_id = :actorId)
          ORDER BY c.created_at DESC LIMIT :limit`,
        { actorId, cashierId: cashierId ?? null, branchIds: branchIds ?? null, limit, isAdmin: mayViewAll })
      ]);
      return rows;
    },

    async saveProcedureTemplate(input, actorId, branchIds, id = null) {
      if (input.branchId) assertBranchAccess(input.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template global hanya dapat dikelola oleh akun tanpa pembatasan cabang');
      }
      if (id) {
        const [row] = await select(db, `
          UPDATE pos_store_procedure_templates
          SET branch_id = :branchId, code = :code, title = :title, category = :category,
              steps = :steps::jsonb, active = :active, updated_by = :actorId, updated_at = now()
          WHERE id = :id AND (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
          RETURNING id, branch_id AS "branchId", code, title, category, steps, active, updated_at AS "updatedAt"`,
        { id, ...input, branchId: input.branchId ?? null, steps: JSON.stringify(input.steps), actorId, branchIds: branchIds ?? null });
        if (!row) throw new AppError(404, 'PROCEDURE_TEMPLATE_NOT_FOUND', 'Template prosedur tidak ditemukan');
        return row;
      }
      const [row] = await select(db, `
        INSERT INTO pos_store_procedure_templates(id, branch_id, code, title, category, steps, active, created_by, updated_by)
        VALUES(:id, :branchId, :code, :title, :category, :steps::jsonb, :active, :actorId, :actorId)
        RETURNING id, branch_id AS "branchId", code, title, category, steps, active, created_at AS "createdAt"`,
      { id: randomUUID(), ...input, branchId: input.branchId ?? null, steps: JSON.stringify(input.steps), actorId });
      return row;
    },

    async listProcedureTemplates({ branchId, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT id, branch_id AS "branchId", code, title, category, steps, active,
               updated_at AS "updatedAt"
        FROM pos_store_procedure_templates
        WHERE active = true AND (:branchId::uuid IS NULL OR branch_id IS NULL OR branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR branch_id IS NULL OR branch_id = ANY(:branchIds::uuid[]))
        ORDER BY branch_id NULLS FIRST, category, title LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, limit });
    },

    async sampleCheckoutAudits({ branchId, branchIds, from, to, samplingRate, limit = 20 }, actorId) {
      assertBranchAccess(branchId, branchIds);
      return db.transaction(async (transaction) => {
        const candidates = await select(db, `
          SELECT s.id AS "saleId", w.branch_id AS "branchId"
          FROM sales s JOIN inventory_warehouses w ON w.id = s.warehouse_id
          WHERE s.status = 'done' AND w.branch_id = :branchId
            AND s.created_at >= :from AND s.created_at < :to
            AND NOT EXISTS (SELECT 1 FROM pos_checkout_compliance_audits a WHERE a.sale_id = s.id)
            AND random() <= :samplingRate
          ORDER BY s.created_at DESC LIMIT :limit`,
        { branchId, from, to, samplingRate, limit }, transaction);
        const sampled = [];
        for (const sale of candidates) {
          const [row] = await select(db, `
            INSERT INTO pos_checkout_compliance_audits(id, sale_id, branch_id, sampling_rate, sampled_by)
            VALUES(:id, :saleId, :branchId, :samplingRate, :actorId)
            ON CONFLICT(sale_id) DO NOTHING
            RETURNING id, sale_id AS "saleId", branch_id AS "branchId", sampling_rate AS "samplingRate",
                      status, checklist, findings, sampled_at AS "sampledAt"`,
          { id: randomUUID(), ...sale, samplingRate, actorId }, transaction);
          if (row) sampled.push(row);
        }
        return sampled;
      });
    },

    async listCheckoutAudits({ branchId, branchIds, status, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT a.id, a.sale_id AS "saleId", a.branch_id AS "branchId", b.name AS "branchName",
               s.user_id AS "cashierId", cashier.name AS "cashierName", s.total AS "saleTotal",
               a.sampling_rate AS "samplingRate", a.status, a.checklist, a.findings,
               a.sampled_at AS "sampledAt", a.reviewed_at AS "reviewedAt"
        FROM pos_checkout_compliance_audits a JOIN store_branches b ON b.id = a.branch_id
        JOIN sales s ON s.id = a.sale_id JOIN users cashier ON cashier.id = s.user_id
        WHERE (:branchId::uuid IS NULL OR a.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR a.branch_id = ANY(:branchIds::uuid[]))
          AND (:status::varchar IS NULL OR a.status = :status)
        ORDER BY a.sampled_at DESC LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, status: status ?? null, limit });
    },

    async reviewCheckoutAudit(id, { status, checklist, findings }, actorId, branchIds) {
      if (status === 'passed' && checklist.some((item) => !item.passed)) {
        throw new AppError(400, 'CHECKLIST_STATUS_MISMATCH', 'Audit lulus tidak dapat memiliki butir checklist yang gagal');
      }
      if (status === 'failed' && checklist.every((item) => item.passed)) {
        throw new AppError(400, 'CHECKLIST_STATUS_MISMATCH', 'Audit gagal harus memiliki setidaknya satu butir checklist yang gagal');
      }
      const [row] = await select(db, `
        UPDATE pos_checkout_compliance_audits
        SET status = :status, checklist = :checklist::jsonb, findings = :findings,
            reviewed_by = :actorId, reviewed_at = now()
        WHERE id = :id AND status = 'pending'
          AND (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
        RETURNING id, sale_id AS "saleId", status, checklist, findings, reviewed_at AS "reviewedAt"`,
      { id, status, checklist: JSON.stringify(checklist), findings: findings || null, actorId, branchIds: branchIds ?? null });
      if (!row) throw new AppError(409, 'CHECKOUT_AUDIT_NOT_REVIEWABLE', 'Audit tidak ditemukan atau sudah ditinjau');
      return row;
    },

    async saveReviewSchedule(input, actorId, branchIds) {
      assertBranchAccess(input.branchId, branchIds);
      const [row] = await select(db, `
        INSERT INTO pos_cashier_review_schedules
          (id, branch_id, cashier_id, reviewer_id, review_date, review_type, notes, status, created_by)
        VALUES(:id, :branchId, :cashierId, :reviewerId, :reviewDate, :reviewType, :notes, :status, :actorId)
        ON CONFLICT(branch_id, cashier_id, review_date) DO UPDATE SET
          reviewer_id = EXCLUDED.reviewer_id, review_type = EXCLUDED.review_type,
          notes = EXCLUDED.notes, status = EXCLUDED.status, updated_at = now()
        RETURNING id, branch_id AS "branchId", cashier_id AS "cashierId", reviewer_id AS "reviewerId",
                  review_date AS "reviewDate", review_type AS "reviewType", notes, status`,
      { id: randomUUID(), ...input, notes: input.notes || null, actorId });
      return row;
    },

    async listReviewSchedules({ branchId, branchIds, from, to, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT s.id, s.branch_id AS "branchId", b.name AS "branchName", s.cashier_id AS "cashierId",
               cashier.name AS "cashierName", s.reviewer_id AS "reviewerId", reviewer.name AS "reviewerName",
               s.review_date AS "reviewDate", s.review_type AS "reviewType", s.notes, s.status
        FROM pos_cashier_review_schedules s JOIN store_branches b ON b.id = s.branch_id
        JOIN users cashier ON cashier.id = s.cashier_id JOIN users reviewer ON reviewer.id = s.reviewer_id
        WHERE (:branchId::uuid IS NULL OR s.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR s.branch_id = ANY(:branchIds::uuid[]))
          AND (:from::date IS NULL OR s.review_date >= :from) AND (:to::date IS NULL OR s.review_date <= :to)
        ORDER BY s.review_date, cashier.name LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, from: from ?? null, to: to ?? null, limit });
    },

    async listShiftChecklistTemplates({ branchId, phase, branchIds, limit = 100 }) {
      assertBranchAccess(branchId, branchIds);
      return select(db, `
        SELECT id, branch_id AS "branchId", phase, code, title, version, items, active,
               effective_from AS "effectiveFrom", created_at AS "createdAt"
        FROM pos_shift_checklist_templates
        WHERE active = true
          AND (:branchId::uuid IS NULL OR branch_id IS NULL OR branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR branch_id IS NULL OR branch_id = ANY(:branchIds::uuid[]))
          AND (:phase::varchar IS NULL OR phase = :phase)
        ORDER BY branch_id NULLS FIRST, phase, code, version DESC LIMIT :limit`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, phase: phase ?? null, limit });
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

      return db.transaction(async (transaction) => {
        let version = 1;
        let effectiveFrom = new Date();
        if (id) {
          const [current] = await select(db, `
            SELECT id, branch_id AS "branchId", phase, code, title, version, active
            FROM pos_shift_checklist_templates WHERE id = :id FOR UPDATE`,
          { id }, transaction);
          if (!current) throw new AppError(404, 'SHIFT_CHECKLIST_TEMPLATE_NOT_FOUND', 'Template checklist tidak ditemukan');
          if (current.branchId) assertBranchAccess(current.branchId, branchIds);
          else if (Array.isArray(branchIds)) {
            throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template checklist global tidak dapat diedit dari cakupan cabang');
          }
          if (!current.active) throw new AppError(409, 'SHIFT_CHECKLIST_TEMPLATE_INACTIVE', 'Template lama sudah tidak aktif');
          if (current.branchId !== branchId || current.phase !== input.phase || current.code !== input.code) {
            throw new AppError(400, 'SHIFT_CHECKLIST_TEMPLATE_IDENTITY_IMMUTABLE', 'Cabang, fase, dan kode template tidak dapat diubah; buat template baru');
          }
          const [closedVersion] = await select(db, `
            UPDATE pos_shift_checklist_templates
            SET active = false, effective_to = GREATEST(clock_timestamp(), effective_from + interval '1 microsecond')
            WHERE id = :id
            RETURNING effective_to AS "effectiveTo"`,
          { id }, transaction);
          version = Number(current.version) + 1;
          effectiveFrom = closedVersion.effectiveTo;
        } else {
          const [duplicate] = await select(db, `
            SELECT id FROM pos_shift_checklist_templates
            WHERE active = true AND phase = :phase AND lower(code) = lower(:code)
              AND branch_id IS NOT DISTINCT FROM :branchId::uuid`,
          { phase: input.phase, code: input.code, branchId }, transaction);
          if (duplicate) throw new AppError(409, 'SHIFT_CHECKLIST_TEMPLATE_EXISTS', 'Template aktif dengan kode dan cabang tersebut sudah ada');
        }

        const [row] = await select(db, `
          INSERT INTO pos_shift_checklist_templates
            (id, branch_id, phase, code, title, version, items, active, effective_from, created_by)
          VALUES(:id, :branchId, :phase, :code, :title, :version, :items::jsonb, true, :effectiveFrom, :actorId)
          RETURNING id, branch_id AS "branchId", phase, code, title, version, items, active,
                    effective_from AS "effectiveFrom", created_at AS "createdAt"`,
        {
          id: randomUUID(), branchId, phase: input.phase, code: input.code, title: input.title,
          version, items: JSON.stringify(input.items), effectiveFrom, actorId
        }, transaction);
        return row;
      });
    },

    async deactivateShiftChecklistTemplate(id, branchIds) {
      const [row] = await select(db, `
        UPDATE pos_shift_checklist_templates
        SET active = false, effective_to = GREATEST(clock_timestamp(), effective_from + interval '1 microsecond')
        WHERE id = :id AND active = true
          AND (:branchIds::uuid[] IS NULL OR branch_id = ANY(:branchIds::uuid[]))
        RETURNING id, branch_id AS "branchId", phase, code, title, version, items, active,
                  effective_to AS "effectiveTo"`,
      { id, branchIds: branchIds ?? null });
      if (!row) throw new AppError(404, 'SHIFT_CHECKLIST_TEMPLATE_NOT_FOUND', 'Template aktif tidak ditemukan pada cakupan cabang');
      if (row.branchId) assertBranchAccess(row.branchId, branchIds);
      else if (Array.isArray(branchIds)) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Template checklist global tidak dapat diubah dari cakupan cabang');
      }
      return row;
    },

    async completeShiftChecklist({ shiftId, templateId, items, branchIds, actorId, canManage = false }) {
      return db.transaction(async (transaction) => {
        const [shift] = await select(db, `
          SELECT cs.id, cs.user_id AS "userId", cs.warehouse_id AS "warehouseId",
                 w.branch_id AS "branchId", cs.status, cs.opened_at AS "openedAt", cs.closed_at AS "closedAt"
          FROM cashier_shifts cs
          LEFT JOIN inventory_warehouses w ON w.id = cs.warehouse_id
          WHERE cs.id = :shiftId FOR UPDATE OF cs`,
        { shiftId }, transaction);
        if (!shift) throw new AppError(404, 'CASHIER_SHIFT_NOT_FOUND', 'Shift kasir tidak ditemukan');
        if (!shift.branchId) throw new AppError(409, 'SHIFT_BRANCH_REQUIRED', 'Shift kasir tidak memiliki cabang yang dapat diaudit');
        assertBranchAccess(shift.branchId, branchIds);
        if (shift.userId !== actorId && !canManage) {
          throw new AppError(403, 'SHIFT_CHECKLIST_ACCESS_DENIED', 'Checklist hanya dapat dicatat oleh kasir pemilik shift atau supervisor');
        }

        const [template] = await select(db, `
          SELECT id, branch_id AS "branchId", phase, version, items
          FROM pos_shift_checklist_templates
          WHERE id = :templateId AND active = true
            AND (branch_id IS NULL OR branch_id = :branchId)
          FOR SHARE`,
        { templateId, branchId: shift.branchId }, transaction);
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
          const [row] = await select(db, `
            INSERT INTO pos_shift_checklist_completions
              (id, shift_id, branch_id, template_id, template_version, phase, item_key, item_label,
               is_required, is_completed, note, recorded_by, completed_by, completed_at)
            VALUES(:id, :shiftId, :branchId, :templateId, :templateVersion, :phase, :itemKey, :itemLabel,
               :isRequired, :completed, :note, :actorId, :completedBy,
               CASE WHEN :completed THEN clock_timestamp() ELSE NULL END)
            ON CONFLICT(shift_id, template_id, template_version, item_key)
            DO UPDATE SET is_required = EXCLUDED.is_required, is_completed = EXCLUDED.is_completed,
              note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by, completed_by = EXCLUDED.completed_by,
              recorded_at = now(), completed_at = EXCLUDED.completed_at
            RETURNING id, shift_id AS "shiftId", branch_id AS "branchId", template_id AS "templateId",
              template_version AS "templateVersion", phase, item_key AS "itemKey", item_label AS "itemLabel",
              is_required AS required, is_completed AS completed, note, recorded_by AS "recordedBy",
              completed_by AS "completedBy", recorded_at AS "recordedAt", completed_at AS "completedAt"`,
          {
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
      return select(db, `
        WITH shift_phases AS (
          SELECT cs.id AS shift_id, w.branch_id, b.name AS branch_name,
                 timezone(b.timezone, cs.opened_at)::date AS report_date,
                 cs.opened_at AS event_at, 'opening'::varchar AS phase
          FROM cashier_shifts cs
          JOIN inventory_warehouses w ON w.id = cs.warehouse_id
          JOIN store_branches b ON b.id = w.branch_id
          WHERE cs.opened_at IS NOT NULL
            AND (:branchId::uuid IS NULL OR w.branch_id = :branchId)
            AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
            AND timezone(b.timezone, cs.opened_at)::date BETWEEN :from::date AND :to::date
          UNION ALL
          SELECT cs.id, w.branch_id, b.name,
                 timezone(b.timezone, cs.closed_at)::date,
                 cs.closed_at, 'closing'::varchar
          FROM cashier_shifts cs
          JOIN inventory_warehouses w ON w.id = cs.warehouse_id
          JOIN store_branches b ON b.id = w.branch_id
          WHERE cs.status = 'closed' AND cs.closed_at IS NOT NULL
            AND (:branchId::uuid IS NULL OR w.branch_id = :branchId)
            AND (:branchIds::uuid[] IS NULL OR w.branch_id = ANY(:branchIds::uuid[]))
            AND timezone(b.timezone, cs.closed_at)::date BETWEEN :from::date AND :to::date
        ),
        filtered_shifts AS (
          SELECT * FROM shift_phases WHERE (:phase::varchar IS NULL OR phase = :phase)
        ),
        shift_items AS (
          SELECT sp.shift_id, sp.branch_id, sp.branch_name, sp.report_date, sp.phase,
                 t.id AS template_id, t.version AS template_version, item.value AS item_data,
                 item.value->>'key' AS item_key,
                 COALESCE((item.value->>'required')::boolean, false) AS is_required
          FROM filtered_shifts sp
          LEFT JOIN pos_shift_checklist_templates t
            ON (t.branch_id IS NULL OR t.branch_id = sp.branch_id)
           AND t.phase = sp.phase
           AND t.effective_from <= sp.event_at
           AND (t.effective_to IS NULL OR sp.event_at < t.effective_to)
          LEFT JOIN LATERAL jsonb_array_elements(t.items) AS item(value) ON true
        ),
        per_shift AS (
          SELECT si.shift_id, si.branch_id, si.branch_name, si.report_date, si.phase,
                 COUNT(DISTINCT si.template_id)::integer AS template_count,
                 COUNT(si.item_data)::integer AS total_items,
                 COUNT(*) FILTER (WHERE si.item_data IS NOT NULL AND si.is_required)::integer AS required_items,
                 COUNT(*) FILTER (WHERE si.item_data IS NOT NULL AND si.is_required AND c.is_completed)::integer AS completed_required_items,
                 COUNT(*) FILTER (WHERE si.item_data IS NOT NULL AND c.is_completed)::integer AS completed_items
          FROM shift_items si
          LEFT JOIN pos_shift_checklist_completions c
            ON c.shift_id = si.shift_id AND c.template_id = si.template_id
           AND c.template_version = si.template_version AND c.item_key = si.item_key
          GROUP BY si.shift_id, si.branch_id, si.branch_name, si.report_date, si.phase
        )
        SELECT branch_id AS "branchId", branch_name AS "branchName", report_date AS "reportDate", phase,
               COUNT(*)::integer AS "shiftCount",
               COUNT(*) FILTER (WHERE template_count > 0)::integer AS "coveredShifts",
               SUM(template_count)::integer AS "checklistCount",
               SUM(total_items)::integer AS "totalItems",
               SUM(completed_items)::integer AS "completedItems",
               SUM(required_items)::integer AS "requiredItems",
               SUM(completed_required_items)::integer AS "completedRequiredItems",
               COUNT(*) FILTER (WHERE template_count > 0 AND completed_required_items = required_items)::integer AS "compliantShifts",
               CASE WHEN COUNT(*) FILTER (WHERE template_count > 0) = 0 THEN NULL
                 ELSE round(
                   COUNT(*) FILTER (WHERE template_count > 0 AND completed_required_items = required_items) * 100.0
                   / COUNT(*) FILTER (WHERE template_count > 0), 2
                 ) END AS "compliancePercent",
               CASE WHEN SUM(total_items) = 0 THEN NULL
                 ELSE round(SUM(completed_items) * 100.0 / SUM(total_items), 2)
                 END AS "itemCompletionPercent"
        FROM per_shift
        GROUP BY branch_id, branch_name, report_date, phase
        ORDER BY report_date DESC, branch_name, phase`,
      { branchId: branchId ?? null, branchIds: branchIds ?? null, phase: phase ?? null, from, to });
    },

    async saveTrainingGate(input, actorId) {
      const [row] = await select(db, `
        INSERT INTO pos_training_permission_gates(permission_key, training_key, title, active, created_by)
        VALUES(:permissionKey, :trainingKey, :title, :active, :actorId)
        ON CONFLICT(permission_key) DO UPDATE SET training_key = EXCLUDED.training_key,
          title = EXCLUDED.title, active = EXCLUDED.active, updated_at = now()
        RETURNING permission_key AS "permissionKey", training_key AS "trainingKey", title, active`,
      { ...input, actorId });
      return row;
    },

    async listTrainingGates() {
      return select(db, `
        SELECT permission_key AS "permissionKey", training_key AS "trainingKey", title, active,
               created_at AS "createdAt"
        FROM pos_training_permission_gates ORDER BY permission_key`);
    },

    async recordTrainingCompletion(input, actorId) {
      const [row] = await select(db, `
        INSERT INTO pos_training_completions(id, user_id, training_key, completed_by, expires_at, note)
        VALUES(:id, :userId, :trainingKey, :actorId, :expiresAt, :note)
        ON CONFLICT(user_id, training_key) DO UPDATE SET completed_by = EXCLUDED.completed_by,
          completed_at = now(), expires_at = EXCLUDED.expires_at, note = EXCLUDED.note
        RETURNING id, user_id AS "userId", training_key AS "trainingKey",
                  completed_by AS "completedBy", completed_at AS "completedAt", expires_at AS "expiresAt", note`,
      { id: randomUUID(), ...input, expiresAt: input.expiresAt || null, note: input.note || null, actorId });
      return row;
    },

    async listTrainingCompletions({ userId, limit = 100 }) {
      return select(db, `
        SELECT c.id, c.user_id AS "userId", u.name AS "userName", c.training_key AS "trainingKey",
               c.completed_by AS "completedBy", c.completed_at AS "completedAt",
               c.expires_at AS "expiresAt", c.note
        FROM pos_training_completions c JOIN users u ON u.id = c.user_id
        WHERE (:userId::uuid IS NULL OR c.user_id = :userId)
        ORDER BY c.completed_at DESC LIMIT :limit`,
      { userId: userId ?? null, limit });
    },

    async assertPermissionTrained(userId, permissionKey) {
      const [row] = await select(db, `
        SELECT g.training_key AS "trainingKey", g.title,
               EXISTS (SELECT 1 FROM pos_training_completions c
                       WHERE c.user_id = :userId AND c.training_key = g.training_key
                         AND (c.expires_at IS NULL OR c.expires_at > now())) AS completed
        FROM pos_training_permission_gates g
        WHERE g.permission_key = :permissionKey AND g.active = true`,
      { userId, permissionKey });
      if (row && !row.completed) {
        throw new AppError(403, 'POS_TRAINING_REQUIRED', `Selesaikan pelatihan "${row.title}" untuk menggunakan izin ${permissionKey}`);
      }
      return { permissionKey, required: Boolean(row), completed: row ? Boolean(row.completed) : true, trainingKey: row?.trainingKey ?? null };
    }
  };
}

export const posProductivityService = createPosProductivityService();
