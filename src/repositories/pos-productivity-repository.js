import { QueryTypes, Op, Sequelize, Transaction, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { PosSalesTarget, PosCommissionRule, PosCommissionCredit, PosRegister, PosRegisterLogbook, PosSupervisorReviewTask, PosCashierCoaching, PosStoreProcedureTemplate, PosCashierReviewSchedule, PosShiftChecklistTemplate, PosTrainingPermissionGate, CashierShift, InventoryWarehouse, PosCheckoutComplianceAudit, PosShiftChecklistCompletion, PosTrainingCompletion, Sale, User, PosProductivityAuditEvent } from '../config/models.js';
import { upsertReturning, insertReturning, fromJsonText, isDistinctFrom, updateReturning } from './model-rows.js';
/**
 * SQL of pos-productivity-service.js, moved here unchanged. Each method runs one statement through the same helper
 * the service used before; methods are named after the service method that uses them.
 */
export class PosProductivityRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** Branch id arrays are sent as a PostgreSQL array literal so the SQL can use CAST(:branchIds AS uuid[]). */
  select(sql, replacements = {}, transaction) {
    const normalizedReplacements = Array.isArray(replacements.branchIds)
      ? { ...replacements, branchIds: `{${replacements.branchIds.join(',')}}` }
      : replacements;
    return this.db.query(sql, { replacements: normalizedReplacements, type: QueryTypes.SELECT, ...(transaction ? { transaction } : {}) });
  }
  listTargets(...args) {
    return this.select(`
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
        ORDER BY t.target_date DESC, t.hour_of_day, b.name`, ...args);
  }
  statementInsertPosSalesTargets(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(PosSalesTarget, { id: params.id, branchId: params.branchId, targetDate: params.targetDate, hourOfDay: params.hourOfDay, targetAmount: params.targetAmount, createdBy: params.actorId }, ['branchId', 'targetDate', 'hourOfDay'], ['targetAmount'], { transaction }, ['id', 'branchId', 'targetDate', 'hourOfDay', 'targetAmount']);
  }
  listCommissionRules(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosCommissionRule.findAll({
      attributes: ['id', 'name', 'branchId', 'ratePercent', 'effectiveFrom', 'effectiveTo', 'active', 'createdAt'],
      where: { [Op.and]: this.sharedBranchScope(params) },
      order: [['active', 'DESC'], ['branchId', 'ASC NULLS FIRST'], ['effectiveFrom', 'DESC']],
      raw: true,
      transaction
    });
  }
  createCommissionRule(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosCommissionRule, { id: params.id, name: params.name, branchId: params.branchId, ratePercent: params.ratePercent, effectiveFrom: params.effectiveFrom, effectiveTo: params.effectiveTo, active: params.active, createdBy: params.actorId }, { transaction }, ['id', 'name', 'branchId', 'ratePercent', 'effectiveFrom', 'effectiveTo', 'active']);
  }
  calculateCommissionSales(...args) {
    const [params = {}, transaction = undefined] = args;
    return Sale.findAll({
      attributes: ['id', 'total', 'status', 'createdAt', [col('warehouse.branch_id'), 'branchId']],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true }],
      where: { id: params.saleId },
      lock: { level: Transaction.LOCK.UPDATE, of: Sale },
      raw: true,
      transaction
    });
  }
  /** The rule in force on the sale date: a branch rule wins over a global one, then the latest start. */
  calculateCommissionPosCommissionRules(...args) {
    const [params = {}, transaction = undefined] = args;
    const saleDate = Sequelize.cast(params.saleDate, 'date');
    return PosCommissionRule.findAll({
      attributes: ['id', 'ratePercent'],
      where: {
        active: true,
        effectiveFrom: { [Op.lte]: saleDate },
        [Op.and]: [
          { [Op.or]: [{ branchId: null }, { branchId: params.branchId }] },
          { [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: saleDate } }] }
        ]
      },
      order: [['branchId', 'DESC NULLS LAST'], ['effectiveFrom', 'DESC']],
      limit: 1,
      raw: true,
      transaction
    });
  }
  calculateCommissionPosCommissionCredits(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosCommissionCredit.findAll({ attributes: ['id'], where: { ruleId: params.ruleId, saleId: params.saleId }, limit: 1, raw: true, transaction });
  }
  statementPosCommissionCredits(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosCommissionCredit.findAll({ attributes: ['id', 'ruleId', 'saleId', 'userId', 'saleAmount', 'sharePercent', 'commissionAmount', 'calculatedAt'], where: { ruleId: params.ruleId, saleId: params.saleId }, order: [['userId', 'ASC']], raw: true, transaction });
  }
  statementUsers(...args) {
    const [params = {}, transaction = undefined] = args;
    return User.findAll({ attributes: ['id'], where: { id: this.idList(params.userIds) ?? [], active: true }, raw: true, transaction });
  }
  statementInsertPosCommissionCredits(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosCommissionCredit, { id: params.id, ruleId: params.ruleId, saleId: params.saleId, userId: params.userId, saleAmount: params.saleAmount, sharePercent: params.sharePercent, commissionAmount: params.commissionAmount, calculatedBy: params.actorId }, { transaction }, ['id', 'ruleId', 'saleId', 'userId', 'saleAmount', 'sharePercent', 'commissionAmount', 'calculatedAt']);
  }
  listCommissionCredits(...args) {
    return this.select(`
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
        ORDER BY c.calculated_at DESC LIMIT 200`, ...args);
  }
  statementPosRegisters(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosRegister.findAll({ attributes: ['id'], where: { id: params.registerId, branchId: params.branchId, active: true }, raw: true, transaction });
  }
  statementInsertPosRegisterLogbook(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosRegisterLogbook, { id: params.id, branchId: params.branchId, registerId: params.registerId, entryType: params.entryType, severity: params.severity, note: params.note, reference: params.reference, createdBy: params.actorId }, { transaction }, ['id', 'branchId', 'registerId', 'entryType', 'severity', 'note', 'reference', 'createdBy', 'createdAt']);
  }
  listLogbook(...args) {
    return this.select(`
        SELECT l.id, l.branch_id AS "branchId", b.name AS "branchName", l.register_id AS "registerId",
               r.name AS "registerName", l.entry_type AS "entryType", l.severity, l.note, l.reference,
               l.created_by AS "createdBy", u.name AS "createdByName", l.created_at AS "createdAt"
        FROM pos_register_logbook l JOIN store_branches b ON b.id = l.branch_id
        LEFT JOIN pos_registers r ON r.id = l.register_id LEFT JOIN users u ON u.id = l.created_by
        WHERE (:branchId::uuid IS NULL OR l.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR l.branch_id = ANY(:branchIds::uuid[]))
        ORDER BY l.created_at DESC LIMIT :limit`, ...args);
  }
  createReviewTask(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosSupervisorReviewTask, { id: params.id, branchId: params.branchId, taskType: params.taskType, title: params.title, details: params.details, subjectUserId: params.subjectUserId, assignedTo: params.assignedTo, dueAt: params.dueAt, createdBy: params.actorId }, { transaction }, ['id', 'branchId', 'taskType', 'title', 'details', 'subjectUserId', 'assignedTo', 'dueAt', 'status', 'createdBy', 'createdAt']);
  }
  listReviewTasks(...args) {
    return this.select(`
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
        ORDER BY t.due_at NULLS LAST, t.created_at DESC LIMIT :limit`, ...args);
  }
  decideReviewTask(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosSupervisorReviewTask, {
      status: params.status, decisionNote: params.decisionNote, decidedBy: params.actorId, decidedAt: fn('now')
    }, {
      where: {
        id: params.id,
        status: ['open', 'in_review'],
        ...this.ownBranchScope(params),
        [Op.and]: [isDistinctFrom('createdBy', params.actorId, Op), isDistinctFrom('subjectUserId', params.actorId, Op)]
      },
      transaction
    }, ['id', 'status', 'decisionNote', 'decidedBy', 'decidedAt']);
  }
  createCoaching(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosCashierCoaching, { id: params.id, branchId: params.branchId, cashierId: params.cashierId, authorId: params.actorId, subject: params.subject, privateNote: params.privateNote, followUpAt: params.followUpAt }, { transaction }, ['id', 'branchId', 'cashierId', 'authorId', 'subject', 'privateNote', 'followUpAt', 'createdAt']);
  }
  listPrivateCoaching(...args) {
    return this.select(`
          SELECT c.id, c.branch_id AS "branchId", c.cashier_id AS "cashierId", cashier.name AS "cashierName",
                 c.author_id AS "authorId", c.subject, c.private_note AS "privateNote",
                 c.follow_up_at AS "followUpAt", c.created_at AS "createdAt"
          FROM pos_cashier_coaching c JOIN users cashier ON cashier.id = c.cashier_id
          WHERE (:branchIds::uuid[] IS NULL OR c.branch_id = ANY(:branchIds::uuid[]))
            AND (:cashierId::uuid IS NULL OR c.cashier_id = :cashierId)
            AND (:isAdmin::boolean = true OR c.cashier_id = :actorId OR c.author_id = :actorId)
          ORDER BY c.created_at DESC LIMIT :limit`, ...args);
  }
  statementUpdatePosStoreProcedureTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosStoreProcedureTemplate, {
      branchId: params.branchId, code: params.code, title: params.title, category: params.category,
      steps: fromJsonText(params.steps), active: params.active, updatedBy: params.actorId
    }, { where: { id: params.id, ...this.ownBranchScope(params) }, transaction },
    ['id', 'branchId', 'code', 'title', 'category', 'steps', 'active', 'updatedAt']);
  }
  statementInsertPosStoreProcedureTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosStoreProcedureTemplate, { id: params.id, branchId: params.branchId, code: params.code, title: params.title, category: params.category, steps: fromJsonText(params.steps), active: params.active, createdBy: params.actorId, updatedBy: params.actorId }, { transaction }, ['id', 'branchId', 'code', 'title', 'category', 'steps', 'active', 'createdAt']);
  }
  listProcedureTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosStoreProcedureTemplate.findAll({
      attributes: ['id', 'branchId', 'code', 'title', 'category', 'steps', 'active', 'updatedAt'],
      where: { active: true, [Op.and]: this.sharedBranchScope(params) },
      order: [['branchId', 'ASC NULLS FIRST'], ['category', 'ASC'], ['title', 'ASC']],
      limit: params.limit,
      raw: true,
      transaction
    });
  }
  /** A random sample (each sale kept with probability samplingRate) of completed, not yet audited sales. */
  sampleCheckoutAudits(...args) {
    const [params = {}, transaction = undefined] = args;
    return Sale.findAll({
      attributes: [['id', 'saleId'], [col('warehouse.branch_id'), 'branchId']],
      include: [
        { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: params.branchId } },
        { model: PosCheckoutComplianceAudit, as: 'complianceAudit', attributes: [], required: false }
      ],
      where: {
        status: 'done',
        createdAt: { [Op.gte]: params.from, [Op.lt]: params.to },
        '$complianceAudit.id$': null,
        [Op.and]: [Sequelize.where(fn('random'), { [Op.lte]: params.samplingRate })]
      },
      order: [['createdAt', 'DESC']],
      limit: params.limit,
      subQuery: false,
      raw: true,
      transaction
    });
  }
  /** Samples a sale once: `[audit]` when created, `[]` when the sale was already sampled. */
  async statementInsertPosCheckoutComplianceAudits(...args) {
    const [params = {}, transaction = undefined] = args;
    const [audit, created] = await PosCheckoutComplianceAudit.findOrCreate({
      where: { saleId: params.saleId },
      defaults: { id: params.id, branchId: params.branchId, samplingRate: params.samplingRate, sampledBy: params.actorId },
      transaction
    });
    if (!created) return [];
    const { id, saleId, branchId, samplingRate, status, checklist, findings, sampledAt } = audit.get({ plain: true });
    return [{ id, saleId, branchId, samplingRate, status, checklist, findings, sampledAt }];
  }
  listCheckoutAudits(...args) {
    return this.select(`
        SELECT a.id, a.sale_id AS "saleId", a.branch_id AS "branchId", b.name AS "branchName",
               s.user_id AS "cashierId", cashier.name AS "cashierName", s.total AS "saleTotal",
               a.sampling_rate AS "samplingRate", a.status, a.checklist, a.findings,
               a.sampled_at AS "sampledAt", a.reviewed_at AS "reviewedAt"
        FROM pos_checkout_compliance_audits a JOIN store_branches b ON b.id = a.branch_id
        JOIN sales s ON s.id = a.sale_id JOIN users cashier ON cashier.id = s.user_id
        WHERE (:branchId::uuid IS NULL OR a.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR a.branch_id = ANY(:branchIds::uuid[]))
          AND (:status::varchar IS NULL OR a.status = :status)
        ORDER BY a.sampled_at DESC LIMIT :limit`, ...args);
  }
  reviewCheckoutAudit(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosCheckoutComplianceAudit, {
      status: params.status, checklist: fromJsonText(params.checklist), findings: params.findings, reviewedBy: params.actorId, reviewedAt: fn('now')
    }, { where: { id: params.id, status: 'pending', ...this.ownBranchScope(params) }, transaction },
    ['id', 'saleId', 'status', 'checklist', 'findings', 'reviewedAt']);
  }
  saveReviewSchedule(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(PosCashierReviewSchedule, { id: params.id, branchId: params.branchId, cashierId: params.cashierId, reviewerId: params.reviewerId, reviewDate: params.reviewDate, reviewType: params.reviewType, notes: params.notes, status: params.status, createdBy: params.actorId }, ['branchId', 'cashierId', 'reviewDate'], ['reviewerId', 'reviewType', 'notes', 'status'], { transaction }, ['id', 'branchId', 'cashierId', 'reviewerId', 'reviewDate', 'reviewType', 'notes', 'status']);
  }
  listReviewSchedules(...args) {
    return this.select(`
        SELECT s.id, s.branch_id AS "branchId", b.name AS "branchName", s.cashier_id AS "cashierId",
               cashier.name AS "cashierName", s.reviewer_id AS "reviewerId", reviewer.name AS "reviewerName",
               s.review_date AS "reviewDate", s.review_type AS "reviewType", s.notes, s.status
        FROM pos_cashier_review_schedules s JOIN store_branches b ON b.id = s.branch_id
        JOIN users cashier ON cashier.id = s.cashier_id JOIN users reviewer ON reviewer.id = s.reviewer_id
        WHERE (:branchId::uuid IS NULL OR s.branch_id = :branchId)
          AND (:branchIds::uuid[] IS NULL OR s.branch_id = ANY(:branchIds::uuid[]))
          AND (:from::date IS NULL OR s.review_date >= :from) AND (:to::date IS NULL OR s.review_date <= :to)
        ORDER BY s.review_date, cashier.name LIMIT :limit`, ...args);
  }
  listShiftChecklistTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosShiftChecklistTemplate.findAll({
      attributes: ['id', 'branchId', 'phase', 'code', 'title', 'version', 'items', 'active', 'effectiveFrom', 'createdAt'],
      where: {
        active: true,
        ...(params.phase == null ? {} : { phase: params.phase }),
        [Op.and]: this.sharedBranchScope(params)
      },
      order: [['branchId', 'ASC NULLS FIRST'], ['phase', 'ASC'], ['code', 'ASC'], ['version', 'DESC']],
      limit: params.limit,
      raw: true,
      transaction
    });
  }
  statementPosShiftChecklistTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosShiftChecklistTemplate.findAll({ attributes: ['id', 'branchId', 'phase', 'code', 'title', 'version', 'active'], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  statementUpdatePosShiftChecklistTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosShiftChecklistTemplate, { active: false, effectiveTo: this.retiredAt() }, { where: { id: params.id }, transaction }, ['effectiveTo']);
  }
  statementPosShiftChecklistTemplates2(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosShiftChecklistTemplate.findAll({
      attributes: ['id'],
      where: {
        active: true,
        phase: params.phase,
        branchId: params.branchId ?? null,
        [Op.and]: [Sequelize.where(fn('lower', col('code')), fn('lower', params.code))]
      },
      raw: true,
      transaction
    });
  }
  statementInsertPosShiftChecklistTemplates(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(PosShiftChecklistTemplate, { id: params.id, branchId: params.branchId, phase: params.phase, code: params.code, title: params.title, version: params.version, items: fromJsonText(params.items), active: true, effectiveFrom: params.effectiveFrom, createdBy: params.actorId }, { transaction }, ['id', 'branchId', 'phase', 'code', 'title', 'version', 'items', 'active', 'effectiveFrom', 'createdAt']);
  }
  deactivateShiftChecklistTemplate(...args) {
    const [params = {}, transaction = undefined] = args;
    return updateReturning(PosShiftChecklistTemplate, { active: false, effectiveTo: this.retiredAt() }, {
      where: { id: params.id, active: true, ...this.ownBranchScope(params) }, transaction
    }, ['id', 'branchId', 'phase', 'code', 'title', 'version', 'items', 'active', 'effectiveTo']);
  }
  completeShiftChecklist(...args) {
    const [params = {}, transaction = undefined] = args;
    return CashierShift.findAll({
      attributes: ['id', 'userId', 'warehouseId', [col('warehouse.branch_id'), 'branchId'], 'status', 'openedAt', 'closedAt'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: false }],
      where: { id: params.shiftId },
      lock: { level: Transaction.LOCK.UPDATE, of: CashierShift },
      raw: true,
      transaction
    });
  }
  statementPosShiftChecklistTemplates3(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosShiftChecklistTemplate.findAll({
      attributes: ['id', 'branchId', 'phase', 'version', 'items'],
      where: { id: params.templateId, active: true, [Op.or]: [{ branchId: null }, { branchId: params.branchId }] },
      lock: Transaction.LOCK.SHARE,
      raw: true,
      transaction
    });
  }
  /** Records one checklist item of a shift, replacing an earlier answer for the same template version and item. */
  statementInsertPosShiftChecklistCompletions(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(PosShiftChecklistCompletion, {
      id: params.id, shiftId: params.shiftId, branchId: params.branchId, templateId: params.templateId,
      templateVersion: params.templateVersion, phase: params.phase, itemKey: params.itemKey, itemLabel: params.itemLabel,
      isRequired: params.isRequired, isCompleted: params.completed, note: params.note, recordedBy: params.actorId,
      completedBy: params.completedBy, recordedAt: fn('now'), completedAt: params.completed ? fn('clock_timestamp') : null
    }, ['shiftId', 'templateId', 'templateVersion', 'itemKey'],
    ['isRequired', 'isCompleted', 'note', 'recordedBy', 'completedBy', 'recordedAt', 'completedAt'], { transaction },
    ['id', 'shiftId', 'branchId', 'templateId', 'templateVersion', 'phase', 'itemKey', 'itemLabel', ['isRequired', 'required'],
      ['isCompleted', 'completed'], 'note', 'recordedBy', 'completedBy', 'recordedAt', 'completedAt']);
  }
  getShiftChecklistCompliance(...args) {
    return this.select(`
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
        ORDER BY report_date DESC, branch_name, phase`, ...args);
  }
  saveTrainingGate(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(PosTrainingPermissionGate, { permissionKey: params.permissionKey, trainingKey: params.trainingKey, title: params.title, active: params.active, createdBy: params.actorId }, ['permissionKey'], ['trainingKey', 'title', 'active'], { transaction }, ['permissionKey', 'trainingKey', 'title', 'active']);
  }
  listTrainingGates(...args) {
    const [params = {}, transaction = undefined] = args;
    return PosTrainingPermissionGate.findAll({ attributes: ['permissionKey', 'trainingKey', 'title', 'active', 'createdAt'], order: [['permissionKey', 'ASC']], raw: true, transaction });
  }
  recordTrainingCompletion(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(PosTrainingCompletion, {
      id: params.id, userId: params.userId, trainingKey: params.trainingKey, completedBy: params.actorId,
      completedAt: fn('now'), expiresAt: params.expiresAt, note: params.note
    }, ['userId', 'trainingKey'], ['completedBy', 'completedAt', 'expiresAt', 'note'], { transaction },
    ['id', 'userId', 'trainingKey', 'completedBy', 'completedAt', 'expiresAt', 'note']);
  }
  listTrainingCompletions(...args) {
    return this.select(`
        SELECT c.id, c.user_id AS "userId", u.name AS "userName", c.training_key AS "trainingKey",
               c.completed_by AS "completedBy", c.completed_at AS "completedAt",
               c.expires_at AS "expiresAt", c.note
        FROM pos_training_completions c JOIN users u ON u.id = c.user_id
        WHERE (:userId::uuid IS NULL OR c.user_id = :userId)
        ORDER BY c.completed_at DESC LIMIT :limit`, ...args);
  }
  /** Active training gates of a permission, each with whether the user holds a valid (unexpired) completion. */
  async assertPermissionTrained(...args) {
    const [params = {}, transaction = undefined] = args;
    const gates = await PosTrainingPermissionGate.findAll({
      attributes: ['trainingKey', 'title'], where: { permissionKey: params.permissionKey, active: true }, raw: true, transaction
    });
    if (!gates.length) return [];
    const completions = await PosTrainingCompletion.findAll({
      attributes: ['trainingKey'],
      where: {
        userId: params.userId,
        trainingKey: gates.map((gate) => gate.trainingKey),
        [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: fn('now') } }]
      },
      raw: true,
      transaction
    });
    const completed = new Set(completions.map((row) => row.trainingKey));
    return gates.map((gate) => ({ ...gate, completed: completed.has(gate.trainingKey) }));
  }
  /** Resolves to `[[], { rowCount: 1 }]`, the shape of the untyped INSERT it replaced. */
  recordAuditEvent(replacements) {
    return PosProductivityAuditEvent.create({
      id: replacements.id, actorId: replacements.actorId, action: replacements.action, endpoint: replacements.endpoint,
      statusCode: replacements.statusCode, ipAddress: replacements.ipAddress
    }).then(() => [[], { rowCount: 1 }]);
  }
  /** Id list from an array, null, or a PostgreSQL array literal such as '{a,b}'. */
  idList(value) {
    if (value == null) return null;
    if (Array.isArray(value)) return value;
    return String(value).replace(/^\{|\}$/g, '').split(',').map((id) => id.trim()).filter(Boolean);
  }
  /** `(:branchId IS NULL OR branch_id IS NULL OR branch_id = :branchId)` and the same for a branch id list. */
  sharedBranchScope(params) {
    const branchIds = this.idList(params.branchIds);
    return [
      params.branchId == null ? {} : { [Op.or]: [{ branchId: null }, { branchId: params.branchId }] },
      branchIds == null ? {} : { [Op.or]: [{ branchId: null }, { branchId: branchIds }] }
    ];
  }
  /** `(:branchIds IS NULL OR branch_id = ANY(:branchIds))`. */
  ownBranchScope(params) {
    const branchIds = this.idList(params.branchIds);
    return branchIds == null ? {} : { branchId: branchIds };
  }
  /** Retiring a template ends it now, but always strictly after its start. */
  retiredAt() {
    return literal("GREATEST(clock_timestamp(), effective_from + interval '1 microsecond')");
  }
}
