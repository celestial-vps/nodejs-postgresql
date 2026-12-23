import { sequelize } from '../config/database.js';
import { Op, fn, Sequelize, col, literal, where as sqlWhere, cast } from 'sequelize';
import { HREmployee, HRJobLevel, HRJobFamily, HRCompetency, HRPositionCompetency, HRWorkCalendar, HRWorkPattern, HREmployeeWorkPattern, HRAttendanceAdjustmentRequest, HRTeamLeaveBlock, HROrgStructureVersion, HRCandidateReference, HRJobOpening, HRInternalJobInterest, HRCandidateAssessment, HRRecruitmentOffer, HRPerformanceCycle, HRPerformanceCalibration, HRSurveyDefinition, HRSurveyResponse, HRSafetyIncident, HREmployeeHealthCheck, HREmployeeCertification, HRTrainingReimbursement, HRInternalFormTemplate, HREmployeeAsset, HRGovernanceRecord, HRGovernanceAudit, HRTemporaryAccessGrant, HRAttendanceRecord, HRCandidate, HREmployeeCompetency, HREmployeeHistory, HRLeaveCarryoverRule, HRLeavePolicy, HRPerformanceGoal, HRPosition, HRRecruitmentOfferTemplate, User, HRServiceRequest, HRShiftAssignment, HRShiftTemplate } from '../config/models.js';
import { upsertReturning, insertReturning, isDistinctFrom, updateReturning, fromJsonText, columnAliases, columnAttributes, pickColumns } from './model-rows.js';
import { currentAssignments, latestAssignmentByEmployee, roundRatio } from './hris-assignment-rows.js';
/**
 * SQL of hris-governance-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class HrisGovernanceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  employeeForUser(replacements = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id'], where: { userId: replacements.userId, status: 'active' }, raw: true, transaction });
  }
  audit(replacements = {}, transaction = undefined) {
    return HRGovernanceAudit.create({ id: replacements.id, actorId: replacements.actorId, action: replacements.action, recordType: replacements.type, recordId: replacements.recordId, beforeData: fromJsonText(replacements.beforeData), afterData: fromJsonText(replacements.afterData) }, { transaction }).then(() => []);
  }
  jobCatalogJobLevels(replacements = {}, transaction = undefined) {
    return HRJobLevel.findAll({ attributes: ['id', 'code', 'name', 'rank', 'description', ['created_at', 'created_at']], order: [['rank', 'ASC']], raw: true, transaction });
  }
  jobCatalogJobFamilies(replacements = {}, transaction = undefined) {
    return HRJobFamily.findAll({ attributes: ['id', 'code', 'name', 'description', ['created_at', 'created_at']], order: [['name', 'ASC']], raw: true, transaction });
  }
  jobCatalogCompetencies(replacements = {}, transaction = undefined) {
    return HRCompetency.findAll({ attributes: ['id', 'code', 'name', 'category', 'description', ['created_at', 'created_at']], order: [['category', 'ASC'], ['name', 'ASC']], raw: true, transaction });
  }
  /** Positions by title, each with its required competencies as `[{ id, name, requiredLevel }]`. */
  async jobCatalogPositions(replacements = {}, transaction = undefined) {
    const positions = await HRPosition.findAll({ attributes: ['id', 'title', ['job_level_id', 'job_level_id']], order: [['title', 'ASC']], raw: true, transaction });
    const links = await HRPositionCompetency.findAll({
      attributes: ['positionId', 'requiredLevel', [col('competency.id'), 'competencyId'], [col('competency.name'), 'competencyName']],
      include: [{ model: HRCompetency, as: 'competency', attributes: [], required: true }], raw: true, transaction
    });
    return positions.map((position) => ({
      ...position,
      competencies: links.filter((link) => link.positionId === position.id)
        .map((link) => ({ id: link.competencyId, name: link.competencyName, requiredLevel: link.requiredLevel }))
    }));
  }
  saveJobLevel(replacements = {}, transaction = undefined) {
    return upsertReturning(HRJobLevel, { id: replacements.id, code: replacements.code, name: replacements.name, rank: replacements.rank, description: replacements.description }, ['code'], ['name', 'rank', 'description'], { transaction }, ['id', 'code', 'name', 'rank', 'description', ['createdAt', 'created_at']]);
  }
  saveJobFamily(replacements = {}, transaction = undefined) {
    return upsertReturning(HRJobFamily, { id: replacements.id, code: replacements.code, name: replacements.name, description: replacements.description }, ['code'], ['name', 'description'], { transaction }, ['id', 'code', 'name', 'description', ['createdAt', 'created_at']]);
  }
  saveCompetency(replacements = {}, transaction = undefined) {
    return upsertReturning(HRCompetency, { id: replacements.id, code: replacements.code, name: replacements.name, category: replacements.category, description: replacements.description }, ['code'], ['name', 'category', 'description'], { transaction }, ['id', 'code', 'name', 'category', 'description', ['createdAt', 'created_at']]);
  }
  setPositionCompetenciesDelete(replacements = {}, transaction = undefined) {
    return HRPositionCompetency.destroy({ where: { positionId: replacements.positionId }, transaction });
  }
  setPositionCompetenciesInsert(replacements = {}, transaction = undefined) {
    return HRPositionCompetency.create({ positionId: replacements.positionId, competencyId: replacements.competencyId, requiredLevel: replacements.level }, { transaction });
  }
  assessCompetency(replacements = {}, transaction = undefined) {
    return upsertReturning(HREmployeeCompetency, {
      id: replacements.id, employeeId: replacements.employeeId, competencyId: replacements.competencyId, assessedLevel: replacements.level,
      assessedBy: replacements.actorId, assessedAt: fn('now'), evidence: replacements.evidence
    }, ['employeeId', 'competencyId'], ['assessedLevel', 'assessedBy', 'assessedAt', 'evidence'], { transaction }, columnAliases(HREmployeeCompetency));
  }
  /** Active employees below the level their current position requires, largest gap first. */
  async competencyGaps(replacements = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({ attributes: ['id', 'employeeCode', 'fullName'], where: { status: 'active' }, raw: true, transaction });
    if (!employees.length) return [];
    const latest = latestAssignmentByEmployee(await currentAssignments({ employeeIds: employees.map((employee) => employee.id), transaction }));
    const positionIds = [...new Set([...latest.values()].map((assignment) => assignment.positionId))];
    if (!positionIds.length) return [];
    const positions = new Map((await HRPosition.findAll({ attributes: ['id', 'title'], where: { id: { [Op.in]: positionIds } }, raw: true, transaction }))
      .map((position) => [position.id, position]));
    const requirements = await HRPositionCompetency.findAll({
      attributes: ['positionId', 'competencyId', 'requiredLevel', [col('competency.name'), 'competencyName']],
      include: [{ model: HRCompetency, as: 'competency', attributes: [], required: true }],
      where: { positionId: { [Op.in]: positionIds } }, raw: true, transaction
    });
    const assessments = await HREmployeeCompetency.findAll({
      attributes: ['employeeId', 'competencyId', 'assessedLevel'], where: { employeeId: { [Op.in]: [...latest.keys()] } }, raw: true, transaction
    });
    const rows = [];
    for (const employee of employees) {
      const position = positions.get(latest.get(employee.id)?.positionId);
      if (!position) continue;
      for (const requirement of requirements.filter((row) => row.positionId === position.id)) {
        const assessed = assessments.filter((row) => row.employeeId === employee.id && row.competencyId === requirement.competencyId);
        for (const assessment of assessed.length ? assessed : [null]) {
          const level = assessment?.assessedLevel ?? null;
          if ((level ?? 0) >= requirement.requiredLevel) continue;
          rows.push({
            employee_id: employee.id, employee_code: employee.employeeCode, full_name: employee.fullName, position_title: position.title,
            competency: requirement.competencyName, required_level: requirement.requiredLevel, assessed_level: level,
            gap: requirement.requiredLevel - (level ?? 0)
          });
        }
      }
    }
    return rows.sort((a, b) => b.gap - a.gap || a.full_name.localeCompare(b.full_name));
  }
  workCalendars(replacements = {}, transaction = undefined) {
    return HRWorkCalendar.findAll({
      attributes: columnAttributes(HRWorkCalendar),
      where: {
        ...(replacements.branchId == null ? {} : { branchId: replacements.branchId }),
        calendarDate: { [Op.between]: [replacements.from, replacements.to] }
      },
      order: [['calendarDate', 'ASC']],
      raw: true,
      transaction
    });
  }
  saveWorkCalendar(replacements = {}, transaction = undefined) {
    return upsertReturning(HRWorkCalendar, { id: replacements.id, branchId: replacements.branchId, calendarDate: replacements.date, name: replacements.name, isWorkingDay: replacements.working, timezone: replacements.timezone, startTime: replacements.startTime, endTime: replacements.endTime }, ['branchId', 'calendarDate'], ['name', 'isWorkingDay', 'timezone', 'startTime', 'endTime'], { transaction }, ['id', ['branchId', 'branch_id'], ['calendarDate', 'calendar_date'], 'name', ['isWorkingDay', 'is_working_day'], 'timezone', ['startTime', 'start_time'], ['endTime', 'end_time']]);
  }
  saveWorkPattern(replacements = {}, transaction = undefined) {
    return upsertReturning(HRWorkPattern, {
      id: replacements.id, code: replacements.code, name: replacements.name, rules: fromJsonText(replacements.rules),
      department: replacements.department, jobTitle: replacements.jobTitle, createdBy: replacements.actorId, active: true
    }, ['code'], ['name', 'rules', 'department', 'jobTitle', 'active'], { transaction }, columnAliases(HRWorkPattern));
  }
  listWorkPatterns(replacements = {}, transaction = undefined) {
    return HRWorkPattern.findAll({ attributes: ['id', 'code', 'name', 'rules', 'department', ['job_title', 'job_title'], 'active', ['created_by', 'created_by'], ['created_at', 'created_at']], where: { active: true }, order: [['name', 'ASC']], raw: true, transaction });
  }
  assignWorkPattern(replacements = {}, transaction = undefined) {
    return insertReturning(HREmployeeWorkPattern, { id: replacements.id, employeeId: replacements.employeeId, workPatternId: replacements.patternId, effectiveFrom: replacements.from, effectiveTo: replacements.to, createdBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['workPatternId', 'work_pattern_id'], ['effectiveFrom', 'effective_from'], ['effectiveTo', 'effective_to'], ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  employeeWorkPatterns(replacements = {}, transaction = undefined) {
    return HREmployeeWorkPattern.findAll({
      attributes: [...columnAttributes(HREmployeeWorkPattern), [col('workPattern.code'), 'code'], [col('workPattern.name'), 'name'], [col('workPattern.rules'), 'rules']],
      include: [{ model: HRWorkPattern, as: 'workPattern', attributes: [], required: true }],
      where: { employeeId: replacements.employeeId },
      order: [['effectiveFrom', 'DESC']],
      raw: true,
      transaction
    });
  }
  requestAttendanceAdjustment(replacements = {}, transaction = undefined) {
    return insertReturning(HRAttendanceAdjustmentRequest, { id: replacements.id, employeeId: replacements.employeeId, attendanceId: replacements.attendanceId, proposedCheckIn: replacements.checkIn, proposedCheckOut: replacements.checkOut, reason: replacements.reason, requestedBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['attendanceId', 'attendance_id'], ['proposedCheckIn', 'proposed_check_in'], ['proposedCheckOut', 'proposed_check_out'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['createdAt', 'created_at'], ['decidedAt', 'decided_at']]);
  }
  attendanceAdjustments(replacements = {}, transaction = undefined) {
    return this.withEmployee(HRAttendanceAdjustmentRequest, {
      where: replacements.status === 'all' ? {} : { status: replacements.status },
      order: [['createdAt', 'DESC']]
    }, transaction);
  }
  decideAttendanceAdjustment(replacements = {}, transaction = undefined) {
    return updateReturning(HRAttendanceAdjustmentRequest, { status: replacements.decision, decidedBy: replacements.actorId, decisionNote: replacements.note, decidedAt: fn('now') }, { where: { id: replacements.id, [Op.and]: [isDistinctFrom('requestedBy', replacements.actorId, Op)] }, transaction }, ['id', ['employeeId', 'employee_id'], ['attendanceId', 'attendance_id'], ['proposedCheckIn', 'proposed_check_in'], ['proposedCheckOut', 'proposed_check_out'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['createdAt', 'created_at'], ['decidedAt', 'decided_at']]);
  }
  /** Applies an approved correction; null check-in/check-out keep the recorded time. Resolves to `[]`. */
  async applyAttendanceCorrection(replacements = {}, transaction = undefined) {
    await HRAttendanceRecord.update({
      ...(replacements.checkIn != null ? { checkInAt: replacements.checkIn } : {}),
      ...(replacements.checkOut != null ? { checkOutAt: replacements.checkOut } : {}),
      approvedBy: replacements.actorId, correctionNote: replacements.note
    }, { where: { id: replacements.attendanceId, employeeId: replacements.employeeId }, transaction });
    return [];
  }
  createTeamLeaveBlock(replacements = {}, transaction = undefined) {
    return insertReturning(HRTeamLeaveBlock, { id: replacements.id, branchId: replacements.branchId, department: replacements.department, startsOn: replacements.startsOn, endsOn: replacements.endsOn, name: replacements.name, createdBy: replacements.actorId }, { transaction }, ['id', ['branchId', 'branch_id'], 'department', ['startsOn', 'starts_on'], ['endsOn', 'ends_on'], 'name', ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  teamLeaveBlocks(replacements = {}, transaction = undefined) {
    return HRTeamLeaveBlock.findAll({ attributes: ['id', ['branch_id', 'branch_id'], 'department', ['starts_on', 'starts_on'], ['ends_on', 'ends_on'], 'name', ['created_by', 'created_by'], ['created_at', 'created_at']], where: { startsOn: { [Op.lte]: replacements.to }, endsOn: { [Op.gte]: replacements.from } }, order: [['startsOn', 'ASC']], raw: true, transaction });
  }
  saveCarryoverRule(replacements = {}, transaction = undefined) {
    return upsertReturning(HRLeaveCarryoverRule, {
      id: replacements.id, leavePolicyId: replacements.policyId, maxDays: replacements.maxDays, expiryMonths: replacements.expiryMonths, active: true
    }, ['leavePolicyId'], ['maxDays', 'expiryMonths', 'active'], { transaction }, columnAliases(HRLeaveCarryoverRule));
  }
  carryoverRules(replacements = {}, transaction = undefined) {
    return HRLeaveCarryoverRule.findAll({
      attributes: [...columnAttributes(HRLeaveCarryoverRule), [col('policy.name'), 'policy_name']],
      include: [{ model: HRLeavePolicy, as: 'policy', attributes: [], required: true }],
      order: [[col('policy.name'), 'ASC']],
      raw: true,
      transaction
    });
  }
  /** Active employees with at least one active direct report in a current assignment, most reports first. */
  async listManagerSpans(replacements = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({
      attributes: ['id', ['employee_code', 'employee_code'], ['full_name', 'full_name'], 'department', ['job_title', 'job_title']],
      where: { status: 'active' }, raw: true, transaction
    });
    const active = new Set(employees.map((employee) => employee.id));
    const reports = new Map();
    for (const assignment of await currentAssignments({ transaction })) {
      if (!assignment.managerEmployeeId || !active.has(assignment.employeeId)) continue;
      reports.set(assignment.managerEmployeeId, (reports.get(assignment.managerEmployeeId) ?? 0) + 1);
    }
    return employees.filter((employee) => reports.has(employee.id))
      .map((employee) => ({ ...employee, direct_reports: reports.get(employee.id) }))
      .sort((a, b) => b.direct_reports - a.direct_reports);
  }
  /**
   * Reporting depth of the active organisation: every active employee without a current manager is a root (depth 0),
   * and current assignments add their active reports one level deeper (at most 20 levels). Returns
   * `[{ max_layers, avg_layers }]` over all tree rows (null when there are none).
   */
  async organizationDepth(replacements = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({ attributes: ['id'], where: { status: 'active' }, raw: true, transaction });
    const active = new Set(employees.map((employee) => employee.id));
    const assignments = await currentAssignments({ transaction });
    const managed = new Set(assignments.filter((assignment) => assignment.managerEmployeeId).map((assignment) => assignment.employeeId));
    const reportsOf = new Map();
    for (const assignment of assignments) {
      if (!assignment.managerEmployeeId || !active.has(assignment.employeeId)) continue;
      if (!reportsOf.has(assignment.managerEmployeeId)) reportsOf.set(assignment.managerEmployeeId, []);
      reportsOf.get(assignment.managerEmployeeId).push(assignment.employeeId);
    }
    const depths = [];
    let level = employees.filter((employee) => !managed.has(employee.id)).map((employee) => employee.id);
    for (let depth = 0; level.length; depth += 1) {
      for (const id of level) depths.push(depth);
      if (depth >= 20) break;
      level = level.flatMap((id) => reportsOf.get(id) ?? []);
    }
    if (!depths.length) return [{ max_layers: null, avg_layers: null }];
    const total = depths.reduce((sum, depth) => sum + depth, 0);
    return [{ max_layers: Math.max(...depths), avg_layers: roundRatio(total, depths.length, 2) }];
  }
  roleTenure(replacements = {}, transaction = undefined) {
    return HREmployee.findAll({
      attributes: ['department', ['job_title', 'job_title'], [fn('COUNT', col('id')), 'headcount'],
        [fn('ROUND', fn('AVG', literal('CURRENT_DATE - "hire_date"')), 1), 'avg_tenure_days']],
      where: { status: 'active' }, group: [col('department'), col('job_title')],
      order: [[col('department'), 'ASC'], [col('job_title'), 'ASC']], raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, headcount: Number(row.headcount) })));
  }
  positionLevels(replacements = {}, transaction = undefined) {
    return HRPosition.findAll({
      attributes: [['job_level_id', 'job_level_id'], [Sequelize.cast(fn('COUNT', col('id')), 'integer'), 'positions']],
      where: { active: true },
      group: ['job_level_id'],
      order: [['jobLevelId', 'ASC']],
      raw: true,
      transaction
    });
  }
  /** Active employees with their latest current assignment (null fields without one). */
  async simulateOrganization(replacements = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({
      attributes: ['id', ['employee_code', 'employee_code'], 'department', ['branch_id', 'branch_id']], where: { status: 'active' }, raw: true, transaction
    });
    const latest = latestAssignmentByEmployee(await currentAssignments({ employeeIds: employees.map((employee) => employee.id), transaction }));
    return employees.map((employee) => {
      const assignment = latest.get(employee.id);
      return {
        ...employee, manager_employee_id: assignment?.managerEmployeeId ?? null, org_unit_id: assignment?.orgUnitId ?? null,
        position_id: assignment?.positionId ?? null
      };
    });
  }
  saveOrganizationSnapshot(replacements = {}, transaction = undefined) {
    return insertReturning(HROrgStructureVersion, { id: replacements.id, versionName: replacements.name, snapshot: fromJsonText(replacements.snapshot), changeSummary: replacements.summary, createdBy: replacements.actorId }, { transaction }, ['id', ['versionName', 'version_name'], 'snapshot', ['changeSummary', 'change_summary'], 'status', ['createdBy', 'created_by'], ['approvedBy', 'approved_by'], ['createdAt', 'created_at'], ['approvedAt', 'approved_at'], ['appliedAt', 'applied_at']]);
  }
  /** Active employees by department and name with their latest current assignment. */
  async currentOrganizationSnapshot(replacements = {}, transaction = undefined) {
    const employees = await HREmployee.findAll({
      attributes: ['id', ['employee_code', 'employee_code'], ['full_name', 'full_name'], 'department', ['job_title', 'job_title'], ['branch_id', 'branch_id']],
      where: { status: 'active' }, order: [['department', 'ASC'], ['fullName', 'ASC']], raw: true, transaction
    });
    const latest = latestAssignmentByEmployee(await currentAssignments({ employeeIds: employees.map((employee) => employee.id), transaction }));
    return employees.map((employee) => {
      const assignment = latest.get(employee.id);
      return {
        ...employee, org_unit_id: assignment?.orgUnitId ?? null, position_id: assignment?.positionId ?? null,
        manager_employee_id: assignment?.managerEmployeeId ?? null, matrix_manager_employee_id: assignment?.matrixManagerEmployeeId ?? null,
        effective_from: assignment?.effectiveFrom ?? null
      };
    });
  }
  organizationSnapshots(replacements = {}, transaction = undefined) {
    return HROrgStructureVersion.findAll({ attributes: ['id', ['version_name', 'version_name'], ['change_summary', 'change_summary'], 'status', ['created_by', 'created_by'], ['approved_by', 'approved_by'], ['created_at', 'created_at'], ['approved_at', 'approved_at'], ['applied_at', 'applied_at']], order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  /** A second person approves or rejects a draft snapshot; approval stamps the time. */
  decideOrganizationSnapshot(replacements = {}, transaction = undefined) {
    return this.updateColumns(HROrgStructureVersion, {
      status: replacements.decision, approvedBy: replacements.actorId,
      ...(replacements.decision === 'approved' ? { approvedAt: fn('now') } : {})
    }, { id: replacements.id, status: 'draft', [Op.and]: [isDistinctFrom('createdBy', replacements.actorId, Op)] }, transaction);
  }
  markOrganizationSnapshotApplied(replacements = {}, transaction = undefined) {
    return updateReturning(HROrgStructureVersion, { status: 'applied', appliedAt: fn('now') }, { where: { id: replacements.id, status: 'approved', [Op.and]: [isDistinctFrom('approvedBy', replacements.actorId, Op)] }, transaction }, ['id', ['versionName', 'version_name'], 'snapshot', ['changeSummary', 'change_summary'], 'status', ['createdBy', 'created_by'], ['approvedBy', 'approved_by'], ['createdAt', 'created_at'], ['approvedAt', 'approved_at'], ['appliedAt', 'applied_at']]);
  }
  candidateAssessments(replacements = {}, transaction = undefined) {
    return HRCandidateAssessment.findAll({
      attributes: [...columnAttributes(HRCandidateAssessment), [col('interviewer.full_name'), 'interviewer_name']],
      include: [{ model: HREmployee, as: 'interviewer', attributes: [], required: false }],
      where: { candidateId: replacements.candidateId },
      order: [['createdAt', 'DESC']],
      raw: true,
      transaction
    });
  }
  /** A reference still pending has no check time yet. */
  createCandidateReference(replacements = {}, transaction = undefined) {
    return insertReturning(HRCandidateReference, {
      id: replacements.id, candidateId: replacements.candidateId, referenceName: replacements.referenceName,
      relationship: replacements.relationship, contactNote: replacements.contactNote, result: replacements.result,
      checkedBy: replacements.actorId, checkedAt: replacements.result === 'pending' ? null : fn('now'), notes: replacements.notes
    }, { transaction }, columnAliases(HRCandidateReference));
  }
  candidateReferences(replacements = {}, transaction = undefined) {
    return HRCandidateReference.findAll({ attributes: ['id', ['candidate_id', 'candidate_id'], ['reference_name', 'reference_name'], 'relationship', ['contact_note', 'contact_note'], 'result', ['checked_by', 'checked_by'], ['checked_at', 'checked_at'], 'notes', ['created_at', 'created_at']], where: { candidateId: replacements.candidateId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  /**
   * Active employees of the opening's department, per current position title, with how many competencies of the
   * positions titled like the opening they meet; best match first. Counts follow the join of the original report
   * (one per required competency, current assignment with that title and assessment row).
   */
  async internalCandidates(replacements = {}, transaction = undefined) {
    const opening = await HRJobOpening.findOne({ attributes: ['title', 'department'], where: { id: replacements.openingId }, raw: true, transaction });
    if (!opening) return [];
    const targets = await HRPosition.findAll({ attributes: ['id'], where: sqlWhere(fn('lower', col('title')), fn('lower', opening.title)), raw: true, transaction });
    const requirements = targets.length ? await HRPositionCompetency.findAll({
      attributes: ['competencyId', 'requiredLevel'], where: { positionId: { [Op.in]: targets.map((target) => target.id) } }, raw: true, transaction
    }) : [];
    const employees = await HREmployee.findAll({
      attributes: ['id', 'employeeCode', 'fullName', 'department'], where: { status: 'active', department: opening.department }, raw: true, transaction
    });
    if (!employees.length) return [];
    const employeeIds = employees.map((employee) => employee.id);
    const assignments = await currentAssignments({ employeeIds, transaction });
    const positionTitles = new Map((await HRPosition.findAll({
      attributes: ['id', 'title'], where: { id: { [Op.in]: [...new Set(assignments.map((assignment) => assignment.positionId))] } }, raw: true, transaction
    })).map((position) => [position.id, position.title]));
    const assessments = requirements.length ? await HREmployeeCompetency.findAll({
      attributes: ['employeeId', 'competencyId', 'assessedLevel'],
      where: { employeeId: { [Op.in]: employeeIds }, competencyId: { [Op.in]: requirements.map((row) => row.competencyId) } }, raw: true, transaction
    }) : [];
    const rows = [];
    for (const employee of employees) {
      const own = assignments.filter((assignment) => assignment.employeeId === employee.id);
      const assignmentsByTitle = new Map();
      for (const assignment of own.length ? own : [null]) {
        const title = assignment ? positionTitles.get(assignment.positionId) ?? null : null;
        assignmentsByTitle.set(title, (assignmentsByTitle.get(title) ?? 0) + 1);
      }
      for (const [title, multiplicity] of assignmentsByTitle) {
        let required = 0;
        let matched = 0;
        for (const requirement of requirements) {
          const assessed = assessments.filter((row) => row.employeeId === employee.id && row.competencyId === requirement.competencyId);
          for (const assessment of assessed.length ? assessed : [null]) {
            required += multiplicity;
            if ((assessment?.assessedLevel ?? 0) >= requirement.requiredLevel) matched += multiplicity;
          }
        }
        rows.push({
          id: employee.id, employee_code: employee.employeeCode, full_name: employee.fullName, department: employee.department,
          current_position: title, required_competencies: required, matched_competencies: matched,
          match_percent: required === 0 ? '0' : roundRatio(matched, required, 1, 100)
        });
      }
    }
    return rows.sort((a, b) => Number(b.match_percent) - Number(a.match_percent) || a.full_name.localeCompare(b.full_name));
  }
  findOpenJobOpening(replacements = {}, transaction = undefined) {
    return HRJobOpening.findAll({ attributes: ['id'], where: { id: replacements.openingId, status: 'open' }, raw: true, transaction });
  }
  insertInternalInterest(replacements = {}, transaction = undefined) {
    return insertReturning(HRInternalJobInterest, { id: replacements.id, employeeId: replacements.employeeId, openingId: replacements.openingId, statement: replacements.statement }, { transaction }, ['id', ['employeeId', 'employee_id'], ['openingId', 'opening_id'], 'statement', 'status', ['reviewedBy', 'reviewed_by'], ['createdAt', 'created_at']]);
  }
  listInternalInterests(replacements = {}, transaction = undefined) {
    return HRInternalJobInterest.findAll({
      attributes: [...columnAttributes(HRInternalJobInterest), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'], [col('opening.title'), 'opening_title']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true },
        { model: HRJobOpening, as: 'opening', attributes: [], required: true }
      ],
      where: replacements.openingId == null ? {} : { openingId: replacements.openingId },
      order: [['createdAt', 'DESC']],
      raw: true,
      transaction
    });
  }
  /** Moves an open interest to a new status; reviewers cannot decide on their own interest. */
  async decideInternalInterest(replacements = {}, transaction = undefined) {
    const own = await HREmployee.findAll({ attributes: ['id'], where: { userId: replacements.actorId }, raw: true, transaction });
    return updateReturning(HRInternalJobInterest, { status: replacements.status, reviewedBy: replacements.actorId }, {
      where: {
        id: replacements.id,
        status: ['submitted', 'reviewing', 'shortlisted'],
        ...(own.length ? { employeeId: { [Op.notIn]: own.map((employee) => employee.id) } } : {})
      },
      transaction
    }, columnAliases(HRInternalJobInterest));
  }
  createCandidateAssessment(replacements = {}, transaction = undefined) {
    return insertReturning(HRCandidateAssessment, { id: replacements.id, candidateId: replacements.candidateId, stage: replacements.stage, interviewerEmployeeId: replacements.interviewerId, rubric: fromJsonText(replacements.rubric), totalScore: replacements.score, recommendation: replacements.recommendation, privateNotes: replacements.notes, createdBy: replacements.actorId }, { transaction }, ['id', ['candidateId', 'candidate_id'], 'stage', ['interviewerEmployeeId', 'interviewer_employee_id'], 'rubric', ['totalScore', 'total_score'], 'recommendation', ['privateNotes', 'private_notes'], ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  candidateStages(replacements = {}, transaction = undefined) {
    return HRCandidate.findAll({
      attributes: ['stage', [Sequelize.cast(fn('COUNT', col('id')), 'integer'), 'count']],
      group: ['stage'],
      order: [['stage', 'ASC']],
      raw: true,
      transaction
    });
  }
  /** Candidates and hires per source (source detail, else source, else 'unknown'), most candidates first. */
  async candidateSources(replacements = {}, transaction = undefined) {
    const groups = await HRCandidate.findAll({
      attributes: ['source', 'sourceDetail', 'stage', [fn('COUNT', col('id')), 'count']],
      group: [col('source'), col('source_detail'), col('stage')], raw: true, transaction
    });
    const bySource = new Map();
    for (const group of groups) {
      const source = group.sourceDetail ?? group.source ?? 'unknown';
      const row = bySource.get(source) ?? { source, candidates: 0, hired: 0 };
      row.candidates += Number(group.count);
      if (group.stage === 'hired') row.hired += Number(group.count);
      bySource.set(source, row);
    }
    return [...bySource.values()].sort((a, b) => b.candidates - a.candidates);
  }
  candidateClosureReasons(replacements = {}, transaction = undefined) {
    return HRCandidate.findAll({
      attributes: [['closure_reason', 'closure_reason'], [Sequelize.cast(fn('COUNT', col('id')), 'integer'), 'count']],
      where: { stage: 'rejected' },
      group: ['closure_reason'],
      order: [[literal('"count"'), 'DESC']],
      raw: true,
      transaction
    });
  }
  timeToHire(replacements = {}, transaction = undefined) {
    return HRCandidate.findAll({
      attributes: [[fn('ROUND', cast(fn('AVG', literal('EXTRACT(EPOCH FROM ("hired_at" - "applied_at")) / 86400.0')), 'numeric'), 1), 'avg_days_to_hire'],
        [fn('COUNT', col('id')), 'hires']],
      where: { hiredAt: { [Op.ne]: null } }, raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, hires: Number(row.hires) })));
  }
  saveOfferTemplate(replacements = {}, transaction = undefined) {
    return upsertReturning(HRRecruitmentOfferTemplate, {
      id: replacements.id, code: replacements.code, name: replacements.name, body: replacements.body,
      fields: fromJsonText(replacements.fields), createdBy: replacements.actorId, active: true
    }, ['code'], ['name', 'body', 'fields', 'active'], { transaction }, columnAliases(HRRecruitmentOfferTemplate));
  }
  createOffer(replacements = {}, transaction = undefined) {
    return insertReturning(HRRecruitmentOffer, { id: replacements.id, candidateId: replacements.candidateId, templateId: replacements.templateId, offerData: fromJsonText(replacements.data), status: 'pending_approval', requestedBy: replacements.actorId }, { transaction }, ['id', ['candidateId', 'candidate_id'], ['templateId', 'template_id'], ['offerData', 'offer_data'], 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]);
  }
  decideOffer(replacements = {}, transaction = undefined) {
    return updateReturning(HRRecruitmentOffer, { status: replacements.decision, decidedBy: replacements.actorId, decisionNote: replacements.note }, { where: { id: replacements.id, status: 'pending_approval', [Op.and]: [isDistinctFrom('requestedBy', replacements.actorId, Op)] }, transaction }, ['id', ['candidateId', 'candidate_id'], ['templateId', 'template_id'], ['offerData', 'offer_data'], 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]);
  }
  listPerformanceCycles(replacements = {}, transaction = undefined) {
    return HRPerformanceCycle.findAll({ attributes: ['id', 'code', 'name', ['starts_on', 'starts_on'], ['ends_on', 'ends_on'], 'configuration', 'status', ['created_by', 'created_by'], ['created_at', 'created_at']], order: [['startsOn', 'DESC']], raw: true, transaction });
  }
  savePerformanceCycle(replacements = {}, transaction = undefined) {
    return upsertReturning(HRPerformanceCycle, { id: replacements.id, code: replacements.code, name: replacements.name, startsOn: replacements.startsOn, endsOn: replacements.endsOn, configuration: fromJsonText(replacements.configuration), status: 'draft', createdBy: replacements.actorId }, ['code'], ['name', 'startsOn', 'endsOn', 'configuration'], { transaction }, ['id', 'code', 'name', ['startsOn', 'starts_on'], ['endsOn', 'ends_on'], 'configuration', 'status', ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  setPerformanceCycleStatus(replacements = {}, transaction = undefined) {
    return updateReturning(HRPerformanceCycle, { status: replacements.status }, { where: { id: replacements.id, [Op.and]: [isDistinctFrom('createdBy', replacements.actorId, Op)] }, transaction }, ['id', 'code', 'name', ['startsOn', 'starts_on'], ['endsOn', 'ends_on'], 'configuration', 'status', ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  savePerformanceGoal(replacements = {}, transaction = undefined) {
    return insertReturning(HRPerformanceGoal, {
      id: replacements.id, cycleId: replacements.cycleId, employeeId: replacements.employeeId, parentGoalId: replacements.parentGoalId,
      title: replacements.title, description: replacements.description, measure: replacements.measure, targetValue: replacements.target,
      weight: replacements.weight, status: 'draft', history: [{ action: 'created', at: new Date().toISOString() }],
      createdBy: replacements.actorId, dueDate: replacements.dueDate
    }, { transaction }, columnAliases(HRPerformanceGoal));
  }
  /** Records progress: null actual value/status keep the stored ones; every call appends a history entry. */
  updatePerformanceGoal(replacements = {}, transaction = undefined) {
    const entry = { action: replacements.action, value: replacements.actualValue ?? null, by: replacements.actorId, at: new Date().toISOString() };
    return this.updateColumns(HRPerformanceGoal, {
      ...(replacements.actualValue != null ? { actualValue: replacements.actualValue } : {}),
      ...(replacements.status != null ? { status: replacements.status } : {}),
      history: literal(`"history" || ${sequelize.escape(JSON.stringify([entry]))}::jsonb`)
    }, { id: replacements.id }, transaction);
  }
  listPerformanceGoals(replacements = {}, transaction = undefined) {
    return HRPerformanceGoal.findAll({
      attributes: [...columnAttributes(HRPerformanceGoal), [col('employee.full_name'), 'employee_name'], [col('cycle.name'), 'cycle_name']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true },
        { model: HRPerformanceCycle, as: 'cycle', attributes: [], required: false }
      ],
      where: this.optionalEmployee(replacements),
      order: [['dueDate', 'ASC NULLS LAST']],
      raw: true,
      transaction
    });
  }
  calibratePerformance(replacements = {}, transaction = undefined) {
    return insertReturning(HRPerformanceCalibration, { id: replacements.id, cycleId: replacements.cycleId, department: replacements.department, employeeId: replacements.employeeId, originalScore: replacements.originalScore, calibratedScore: replacements.calibratedScore, reason: replacements.reason, calibratedBy: replacements.actorId }, { transaction }, ['id', ['cycleId', 'cycle_id'], 'department', ['employeeId', 'employee_id'], ['originalScore', 'original_score'], ['calibratedScore', 'calibrated_score'], 'reason', ['calibratedBy', 'calibrated_by'], ['createdAt', 'created_at']]);
  }
  createSurvey(replacements = {}, transaction = undefined) {
    return insertReturning(HRSurveyDefinition, { id: replacements.id, code: replacements.code, title: replacements.title, questions: fromJsonText(replacements.questions), anonymous: replacements.anonymous, recurrence: replacements.recurrence, startsAt: replacements.startsAt, endsAt: replacements.endsAt, status: 'draft', createdBy: replacements.actorId }, { transaction }, ['id', 'code', 'title', 'questions', 'anonymous', 'recurrence', ['startsAt', 'starts_at'], ['endsAt', 'ends_at'], 'status', ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  setSurveyStatus(replacements = {}, transaction = undefined) {
    return updateReturning(HRSurveyDefinition, { status: replacements.status }, { where: { id: replacements.id }, transaction }, ['id', 'code', 'title', 'status', ['startsAt', 'starts_at'], ['endsAt', 'ends_at']]);
  }
  findOpenSurvey(replacements = {}, transaction = undefined) {
    return HRSurveyDefinition.findAll({
      attributes: columnAttributes(HRSurveyDefinition), where: { id: replacements.surveyId, ...this.openSurveyWhere() }, raw: true, transaction
    });
  }
  insertSurveyResponse(replacements = {}, transaction = undefined) {
    return insertReturning(HRSurveyResponse, { id: replacements.id, surveyId: replacements.surveyId, employeeId: replacements.employeeId, answers: fromJsonText(replacements.answers) }, { transaction }, ['id', ['surveyId', 'survey_id'], ['submittedAt', 'submitted_at']]);
  }
  async surveySummary(replacements = {}, transaction = undefined) {
    const survey = await HRSurveyDefinition.findOne({
      attributes: ['id', 'code', 'title', 'anonymous', 'status'], where: { id: replacements.surveyId }, raw: true, transaction
    });
    if (!survey) return [];
    return [{ ...survey, response_count: await HRSurveyResponse.count({ where: { surveyId: survey.id }, transaction }) }];
  }
  /**
   * HR service requests with SLA flags: `breached` (open past due; null without a due date) and `response_breached`
   * (no first response within sla_hours). Urgent first, then high, then the rest; earliest due first.
   */
  async serviceSlaDashboard(replacements = {}, transaction = undefined) {
    const requests = await HRServiceRequest.findAll({
      attributes: [...pickColumns(HRServiceRequest, ['id', 'category', 'subject', 'priority', 'status', 'due_at', 'first_response_at', 'assigned_to', 'created_at']), 'slaHours'],
      raw: true, transaction
    });
    const now = Date.now();
    const rank = (priority) => ({ urgent: 1, high: 2 }[priority] ?? 3);
    const time = (value) => (value == null ? null : new Date(value).getTime());
    return requests.map(({ slaHours, ...request }) => ({
      ...request,
      breached: ['resolved', 'closed'].includes(request.status) ? false : request.due_at == null ? null : time(request.due_at) < now,
      response_breached: request.first_response_at == null && slaHours != null && time(request.created_at) + slaHours * 3600000 < now
    })).sort((a, b) => rank(a.priority) - rank(b.priority)
      || (a.due_at == null) - (b.due_at == null) || (time(a.due_at) ?? 0) - (time(b.due_at) ?? 0));
  }
  reportSafetyIncident(replacements = {}, transaction = undefined) {
    return insertReturning(HRSafetyIncident, { id: replacements.id, employeeId: replacements.employeeId, branchId: replacements.branchId, occurredAt: replacements.occurredAt, incidentType: replacements.incidentType, severity: replacements.severity, description: replacements.description, reportedBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['branchId', 'branch_id'], ['occurredAt', 'occurred_at'], ['incidentType', 'incident_type'], 'severity', 'description', 'status', ['reportedBy', 'reported_by'], ['investigatorId', 'investigator_id'], ['correctiveActions', 'corrective_actions'], ['createdAt', 'created_at']]);
  }
  updateSafetyIncident(replacements = {}, transaction = undefined) {
    return this.updateColumns(HRSafetyIncident, {
      ...(replacements.status != null ? { status: replacements.status } : {}),
      ...(replacements.investigatorId != null ? { investigatorId: replacements.investigatorId } : {}),
      ...(replacements.actions != null ? { correctiveActions: fromJsonText(replacements.actions) } : {})
    }, { id: replacements.id }, transaction);
  }
  createHealthCheck(replacements = {}, transaction = undefined) {
    return insertReturning(HREmployeeHealthCheck, { id: replacements.id, employeeId: replacements.employeeId, checkType: replacements.checkType, dueOn: replacements.dueOn, restrictionNote: replacements.restrictionNote, reviewedBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['checkType', 'check_type'], ['dueOn', 'due_on'], ['completedOn', 'completed_on'], 'status', ['restrictionNote', 'restriction_note'], ['reviewedBy', 'reviewed_by'], ['createdAt', 'created_at']]);
  }
  healthChecks(replacements = {}, transaction = undefined) {
    return this.withEmployee(HREmployeeHealthCheck, { where: this.optionalEmployee(replacements), order: [['dueOn', 'ASC']] }, transaction);
  }
  updateHealthCheck(replacements = {}, transaction = undefined) {
    return updateReturning(HREmployeeHealthCheck, { status: replacements.status, completedOn: replacements.completedOn, restrictionNote: replacements.restrictionNote }, { where: { id: replacements.id }, transaction }, ['id', ['employeeId', 'employee_id'], ['checkType', 'check_type'], ['dueOn', 'due_on'], ['completedOn', 'completed_on'], 'status', ['restrictionNote', 'restriction_note'], ['reviewedBy', 'reviewed_by'], ['createdAt', 'created_at']]);
  }
  createCertification(replacements = {}, transaction = undefined) {
    return insertReturning(HREmployeeCertification, { id: replacements.id, employeeId: replacements.employeeId, name: replacements.name, issuingBody: replacements.issuingBody, certificateNumber: replacements.certificateNumber, issuedOn: replacements.issuedOn, expiresOn: replacements.expiresOn, documentId: replacements.documentId, createdBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], 'name', ['issuingBody', 'issuing_body'], ['certificateNumber', 'certificate_number'], ['issuedOn', 'issued_on'], ['expiresOn', 'expires_on'], ['documentId', 'document_id'], 'status', ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  certifications(replacements = {}, transaction = undefined) {
    return this.withEmployee(HREmployeeCertification, { where: this.optionalEmployee(replacements), order: [['expiresOn', 'ASC NULLS LAST']] }, transaction);
  }
  requestTrainingReimbursement(replacements = {}, transaction = undefined) {
    return insertReturning(HRTrainingReimbursement, { id: replacements.id, employeeId: replacements.employeeId, courseName: replacements.courseName, examName: replacements.examName, amount: replacements.amount, reason: replacements.reason, createdBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['courseName', 'course_name'], ['examName', 'exam_name'], 'amount', 'reason', 'status', ['decidedBy', 'decided_by'], ['paidAt', 'paid_at'], ['createdBy', 'created_by'], ['createdAt', 'created_at']]);
  }
  listTrainingReimbursements(replacements = {}, transaction = undefined) {
    return this.withEmployee(HRTrainingReimbursement, { where: this.optionalEmployee(replacements), order: [['createdAt', 'DESC']] }, transaction);
  }
  /** Approve/reject a pending request, or mark an approved one paid; never by its creator. */
  decideTrainingReimbursement(replacements = {}, transaction = undefined) {
    const paying = replacements.status === 'paid';
    return this.updateColumns(HRTrainingReimbursement, {
      status: replacements.status, decidedBy: replacements.actorId, ...(paying ? { paidAt: fn('now') } : {})
    }, {
      id: replacements.id, status: paying ? 'approved' : 'pending',
      [Op.and]: [isDistinctFrom('createdBy', replacements.actorId, Op)]
    }, transaction);
  }
  /** Creates the template (version 1) or, for an existing code, replaces its content and bumps the version. */
  async createInternalFormTemplate(replacements = {}, transaction = undefined) {
    const content = { title: replacements.title, formSchema: fromJsonText(replacements.formSchema), approvalSteps: fromJsonText(replacements.steps) };
    const [, created] = await HRInternalFormTemplate.findOrCreate({
      where: { code: replacements.code },
      defaults: { id: replacements.id, code: replacements.code, ...content, version: 1, createdBy: replacements.actorId },
      transaction
    });
    if (!created) {
      await HRInternalFormTemplate.update(content, { where: { code: replacements.code }, transaction });
      await HRInternalFormTemplate.increment('version', { where: { code: replacements.code }, transaction });
    }
    return HRInternalFormTemplate.findAll({ attributes: columnAttributes(HRInternalFormTemplate), where: { code: replacements.code }, raw: true, transaction });
  }
  internalFormTemplates(replacements = {}, transaction = undefined) {
    return HRInternalFormTemplate.findAll({ attributes: ['id', 'code', 'title', ['form_schema', 'form_schema'], ['approval_steps', 'approval_steps'], 'active', 'version', ['created_by', 'created_by'], ['updated_at', 'updated_at']], where: { active: true }, order: [['title', 'ASC']], raw: true, transaction });
  }
  issueEmployeeAsset(replacements = {}, transaction = undefined) {
    return insertReturning(HREmployeeAsset, { id: replacements.id, employeeId: replacements.employeeId, assetType: replacements.assetType, assetTag: replacements.assetTag, description: replacements.description, issuedOn: replacements.issuedOn, issuedBy: replacements.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['assetType', 'asset_type'], ['assetTag', 'asset_tag'], 'description', ['issuedOn', 'issued_on'], ['returnedOn', 'returned_on'], ['conditionOnReturn', 'condition_on_return'], ['issuedBy', 'issued_by'], ['returnedTo', 'returned_to'], 'notes', ['createdAt', 'created_at']]);
  }
  employeeAssets(replacements = {}, transaction = undefined) {
    return this.withEmployee(HREmployeeAsset, {
      where: this.optionalEmployee(replacements), order: [['returnedOn', 'ASC NULLS FIRST'], ['issuedOn', 'DESC']]
    }, transaction);
  }
  /** Returns an issued asset (today unless a date is given); null notes keep the stored ones. */
  returnEmployeeAsset(replacements = {}, transaction = undefined) {
    return this.updateColumns(HREmployeeAsset, {
      returnedOn: replacements.returnedOn ?? literal('CURRENT_DATE'), conditionOnReturn: replacements.condition,
      returnedTo: replacements.actorId, ...(replacements.notes != null ? { notes: replacements.notes } : {})
    }, { id: replacements.id, returnedOn: null }, transaction);
  }
  list(replacements = {}, transaction = undefined) {
    const where = {
      ...(replacements.type == null ? {} : { recordType: replacements.type }),
      ...(replacements.status == null ? {} : { status: replacements.status }),
      ...(replacements.branchId == null ? {} : { branchId: replacements.branchId }),
      ...(replacements.department == null ? {} : { department: replacements.department }),
      ...(replacements.employeeId == null ? {} : {
        [Op.or]: [{ employeeId: replacements.employeeId }, { subjectEmployeeId: replacements.employeeId }, { visibility: 'public' }]
      })
    };
    return HRGovernanceRecord.findAll({
      attributes: [...columnAttributes(HRGovernanceRecord), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'employee_name']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: false }],
      where,
      order: [['createdAt', 'DESC']],
      limit: replacements.limit,
      offset: replacements.offset,
      subQuery: false,
      raw: true,
      transaction
    });
  }
  create(replacements = {}, transaction = undefined) {
    return insertReturning(HRGovernanceRecord, { id: replacements.id, recordType: replacements.type, employeeId: replacements.employeeId, subjectEmployeeId: replacements.subjectEmployeeId, branchId: replacements.branchId, department: replacements.department, status: replacements.status, title: replacements.title, payload: fromJsonText(replacements.payload), visibility: replacements.visibility, dueAt: replacements.dueAt, createdBy: replacements.actorId }, { transaction }, ['id', ['recordType', 'record_type'], ['employeeId', 'employee_id'], ['subjectEmployeeId', 'subject_employee_id'], ['branchId', 'branch_id'], 'department', 'status', 'title', 'payload', 'visibility', ['dueAt', 'due_at'], ['createdBy', 'created_by'], ['decidedBy', 'decided_by'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']]);
  }
  lockGovernanceRecord(replacements = {}, transaction = undefined) {
    return HRGovernanceRecord.findAll({ attributes: ['id', ['record_type', 'record_type'], ['employee_id', 'employee_id'], ['subject_employee_id', 'subject_employee_id'], ['branch_id', 'branch_id'], 'department', 'status', 'title', 'payload', 'visibility', ['due_at', 'due_at'], ['created_by', 'created_by'], ['decided_by', 'decided_by'], ['created_at', 'created_at'], ['updated_at', 'updated_at']], where: { id: replacements.id }, lock: true, raw: true, transaction });
  }
  findEmployeeStatus(replacements = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['status', ['employment_type', 'employment_type']], where: { id: replacements.employeeId }, raw: true, transaction });
  }
  updateEmploymentType(replacements = {}, transaction = undefined) {
    return HREmployee.update({ employmentType: replacements.employmentType }, { where: { id: replacements.employeeId }, transaction });
  }
  updateEmployeeStatus(replacements = {}, transaction = undefined) {
    return HREmployee.update({ status: replacements.status }, { where: { id: replacements.employeeId }, transaction });
  }
  /** Records an employee status change (dated today unless given). Resolves to `[]`. */
  async insertEmployeeStatusHistory(replacements = {}, transaction = undefined) {
    await HREmployeeHistory.create({
      id: replacements.id, employeeId: replacements.employeeId, effectiveDate: replacements.effectiveDate ?? literal('CURRENT_DATE'),
      changeType: 'status', oldValue: fromJsonText(replacements.oldValue), newValue: fromJsonText(replacements.newValue),
      reason: replacements.reason, recordedBy: replacements.actorId
    }, { transaction });
    return [];
  }
  /** Decision by someone other than the creator; a note is merged into the payload as decisionNote. */
  decideGovernanceRecord(replacements = {}, transaction = undefined) {
    return this.updateColumns(HRGovernanceRecord, {
      status: replacements.status, decidedBy: replacements.actorId,
      ...(replacements.note == null ? {} : { payload: literal(`"payload" || ${sequelize.escape(JSON.stringify({ decisionNote: replacements.note }))}::jsonb`) })
    }, { id: replacements.id, [Op.and]: [isDistinctFrom('createdBy', replacements.actorId, Op)] }, transaction);
  }
  async profileCompleteness(replacements = {}, transaction = undefined) {
    const [total, incomplete] = await Promise.all([
      HREmployee.count({ where: { status: 'active' }, transaction }),
      HREmployee.count({ where: { status: 'active', [Op.or]: [{ email: null }, { phone: null }, { department: null }, { jobTitle: null }] }, transaction })
    ]);
    return [{ total, incomplete }];
  }
  /** Active employees whose contract ends within 90 days or probation within 30 days (database date). */
  upcomingContractAndProbationEnds(replacements = {}, transaction = undefined) {
    const within = (days) => ({ [Op.between]: [literal('CURRENT_DATE'), literal(`CURRENT_DATE + ${days}`)] });
    return HREmployee.findAll({
      attributes: pickColumns(HREmployee, ['id', 'employee_code', 'full_name', 'employment_end_date', 'probation_end_date']),
      where: { status: 'active', [Op.or]: [{ employmentEndDate: within(90) }, { probationEndDate: within(30) }] },
      order: [['employmentEndDate', 'ASC NULLS LAST']], raw: true, transaction
    });
  }
  async overdueOnboardingTasks(replacements = {}, transaction = undefined) {
    const total = await HRGovernanceRecord.count({
      where: { recordType: 'onboarding_task', status: { [Op.notIn]: ['completed', 'cancelled'] }, dueAt: { [Op.lt]: literal('CURRENT_DATE') } },
      transaction
    });
    return [{ total }];
  }
  recordsDueSoonByType(replacements = {}, transaction = undefined) {
    return HRGovernanceRecord.findAll({
      attributes: [['record_type', 'record_type'], [fn('COUNT', col('id')), 'count']],
      where: {
        dueAt: { [Op.between]: [literal('CURRENT_DATE'), literal('CURRENT_DATE + 30')] },
        status: { [Op.notIn]: ['completed', 'closed', 'cancelled'] }
      },
      group: [col('record_type')], order: [[literal('"count"'), 'DESC']], raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, count: Number(row.count) })));
  }
  /**
   * Shift assignments of the last 30 days with an attendance exception: no attendance, absent, late, or checked out
   * before the shift end (time of day in the database time zone). Newest first, at most 300 rows.
   */
  async attendanceConformance(replacements = {}, transaction = undefined) {
    const window = { [Op.between]: [literal('CURRENT_DATE - 30'), literal('CURRENT_DATE')] };
    const shifts = await HRShiftAssignment.findAll({
      attributes: ['employeeId', 'workDate', [col('employee.employee_code'), 'employeeCode'], [col('employee.full_name'), 'fullName'], [col('shift.end_time'), 'endTime']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true },
        { model: HRShiftTemplate, as: 'shift', attributes: [], required: true }
      ],
      where: { workDate: window }, raw: true, transaction
    });
    if (!shifts.length) return [];
    const attendance = await HRAttendanceRecord.findAll({
      attributes: ['id', 'employeeId', 'attendanceDate', 'status', [cast(col('check_out_at'), 'time'), 'checkOutTime']],
      where: { employeeId: { [Op.in]: [...new Set(shifts.map((shift) => shift.employeeId))] }, attendanceDate: window }, raw: true, transaction
    });
    const rows = [];
    for (const shift of shifts) {
      const records = attendance.filter((record) => record.employeeId === shift.employeeId && record.attendanceDate === shift.workDate);
      for (const record of records.length ? records : [null]) {
        const leftEarly = record?.checkOutTime != null && String(record.checkOutTime) < String(shift.endTime);
        const exception = !record ? 'missing_attendance'
          : record.status === 'absent' ? 'absent'
            : record.status === 'late' ? 'late'
              : leftEarly ? 'early_departure' : null;
        if (exception) rows.push({ id: shift.employeeId, employee_code: shift.employeeCode, full_name: shift.fullName, work_date: shift.workDate, exception });
      }
    }
    return rows.sort((a, b) => String(b.work_date).localeCompare(String(a.work_date)) || String(a.employee_code).localeCompare(String(b.employee_code)))
      .slice(0, 300);
  }
  /** Employees late at least 3 times in the last 90 days, most often first (max 100). */
  frequentLateness(replacements = {}, transaction = undefined) {
    const lateCount = fn('COUNT', col('HRAttendanceRecord.id'));
    return HRAttendanceRecord.findAll({
      attributes: [[col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), 'full_name'], [lateCount, 'late_count']],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where: { status: 'late', attendanceDate: { [Op.gte]: literal('CURRENT_DATE - 90') } },
      group: [col('employee.id')], having: sqlWhere(lateCount, Op.gte, 3),
      order: [[lateCount, 'DESC']], limit: 100, subQuery: false, raw: true, transaction
    }).then((rows) => rows.map((row) => ({ ...row, late_count: Number(row.late_count) })));
  }
  auditLog(replacements = {}, transaction = undefined) {
    return HRGovernanceAudit.findAll({ attributes: ['id', ['actor_id', 'actor_id'], 'action', ['record_type', 'record_type'], ['record_id', 'record_id'], ['before_data', 'before_data'], ['after_data', 'after_data'], ['ip_address', 'ip_address'], ['created_at', 'created_at']], where: { [Op.and]: [(replacements.type == null ? {} : { recordType: replacements.type })] }, order: [['createdAt', 'DESC']], limit: 200, raw: true, transaction });
  }
  temporaryAccess(replacements = {}, transaction = undefined) {
    return insertReturning(HRTemporaryAccessGrant, { id: replacements.id, userId: replacements.userId, scope: replacements.scope, startsAt: replacements.startsAt, expiresAt: replacements.expiresAt, reason: replacements.reason, requestedBy: replacements.actorId }, { transaction }, ['id', ['userId', 'user_id'], 'scope', ['startsAt', 'starts_at'], ['expiresAt', 'expires_at'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['createdAt', 'created_at']]);
  }
  expireTemporaryAccessGrants(replacements = {}, transaction = undefined) {
    return HRTemporaryAccessGrant.update({ status: 'expired' }, { where: { status: 'approved', expiresAt: { [Op.lte]: fn('now') } }, transaction });
  }
  listTemporaryAccess(replacements = {}, transaction = undefined) {
    return HRTemporaryAccessGrant.findAll({
      attributes: [...columnAttributes(HRTemporaryAccessGrant), [col('user.email'), 'email']],
      include: [{ model: User, as: 'user', attributes: [], required: true }],
      order: [['createdAt', 'DESC']],
      raw: true,
      transaction
    });
  }
  decideTemporaryAccess(replacements = {}, transaction = undefined) {
    return updateReturning(HRTemporaryAccessGrant, { status: replacements.status, decidedBy: replacements.actorId }, { where: { id: replacements.id, [Op.and]: [isDistinctFrom('requestedBy', replacements.actorId, Op)] }, transaction }, ['id', ['userId', 'user_id'], 'scope', ['startsAt', 'starts_at'], ['expiresAt', 'expires_at'], 'reason', 'status', ['requestedBy', 'requested_by'], ['decidedBy', 'decided_by'], ['createdAt', 'created_at']]);
  }
  listSurveys(openOnly = false) {
    return HRSurveyDefinition.findAll({
      attributes: pickColumns(HRSurveyDefinition, ['id', 'code', 'title', 'questions', 'anonymous', 'recurrence', 'starts_at', 'ends_at', 'status', 'created_at']),
      where: openOnly ? this.openSurveyWhere() : {},
      order: [['createdAt', 'DESC']],
      raw: true
    });
  }
  safetyIncidents(status = 'all') {
    return this.withEmployee(HRSafetyIncident, {
      where: status === 'all' ? {} : { status }, order: [['occurredAt', 'DESC']], required: false
    });
  }
  /** Endpoint access trail of the HRIS module (who read or changed what, from which address). */
  recordEndpointAccess(replacements = {}, transaction = undefined) {
    return HRGovernanceAudit.create({ id: replacements.id, actorId: replacements.actorId, action: replacements.action, recordType: replacements.recordType, afterData: fromJsonText(replacements.data), ipAddress: replacements.ipAddress }, { transaction }).then(() => []);
  }
  /** `SELECT t.*, e.employee_code, e.full_name FROM t JOIN hr_employees e ...` for tables owned by an employee. */
  withEmployee(model, { where = {}, order, required = true, employeeName = 'full_name' } = {}, transaction = undefined) {
    return model.findAll({
      attributes: [...columnAttributes(model), [col('employee.employee_code'), 'employee_code'], [col('employee.full_name'), employeeName]],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required }],
      where,
      order,
      raw: true,
      transaction
    });
  }
  /** `(:employeeId IS NULL OR t.employee_id = :employeeId)`. */
  optionalEmployee(replacements) {
    return replacements.employeeId == null ? {} : { employeeId: replacements.employeeId };
  }
  /** Updates the given values (skipped when empty) and resolves to the updated rows keyed by column (`RETURNING *`). */
  async updateColumns(model, values, where, transaction) {
    if (!Object.keys(values).length) {
      return model.findAll({ attributes: columnAttributes(model), where, raw: true, transaction });
    }
    return updateReturning(model, values, { where, transaction }, columnAliases(model));
  }
  /** Where clause of a survey that is open now (status open and inside its optional time window). */
  openSurveyWhere() {
    return {
      status: 'open',
      [Op.and]: [
        { [Op.or]: [{ startsAt: null }, { startsAt: { [Op.lte]: fn('now') } }] },
        { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: fn('now') } }] }
      ]
    };
  }
  /** Active offer templates by name, column-named like the other template rows. */
  listOfferTemplates(replacements = {}, transaction = undefined) {
    return HRRecruitmentOfferTemplate.findAll({
      attributes: ['id', 'code', 'name', 'body', 'fields', 'active', ['created_by', 'created_by'], ['updated_at', 'updated_at']],
      where: { active: true }, order: [['name', 'ASC']], raw: true, transaction
    });
  }
  /** Offers with candidate and template names, newest first (max 200); `status` (optional) filters them. */
  listOffers(replacements = {}, transaction = undefined) {
    return HRRecruitmentOffer.findAll({
      attributes: ['id', ['candidate_id', 'candidate_id'], [col('candidate.full_name'), 'candidate_name'], [col('candidate.email'), 'candidate_email'],
        ['template_id', 'template_id'], [col('template.name'), 'template_name'], ['offer_data', 'offer_data'], 'status', ['requested_by', 'requested_by'],
        [col('requester.name'), 'requested_by_name'], ['decided_by', 'decided_by'], [col('decider.name'), 'decided_by_name'], ['decision_note', 'decision_note'],
        ['created_at', 'created_at'], ['updated_at', 'updated_at']],
      include: [
        { model: HRCandidate, as: 'candidate', attributes: [], required: true },
        { model: HRRecruitmentOfferTemplate, as: 'template', attributes: [], required: false },
        { model: User, as: 'requester', attributes: [], required: false },
        { model: User, as: 'decider', attributes: [], required: false }
      ],
      where: replacements.status ? { status: replacements.status } : {},
      order: [['createdAt', 'DESC']], limit: 200, raw: true, transaction
    });
  }
  /** Calibrations of a performance cycle (or all cycles) with the employee, newest first (max 500). */
  listCalibrations(replacements = {}, transaction = undefined) {
    return HRPerformanceCalibration.findAll({
      attributes: ['id', ['cycle_id', 'cycle_id'], 'department', ['employee_id', 'employee_id'], [col('employee.employee_code'), 'employee_code'],
        [col('employee.full_name'), 'employee_name'], ['original_score', 'original_score'], ['calibrated_score', 'calibrated_score'], 'reason',
        ['calibrated_by', 'calibrated_by'], [col('calibrator.name'), 'calibrated_by_name'], ['created_at', 'created_at']],
      include: [
        { model: HREmployee, as: 'employee', attributes: [], required: true },
        { model: User, as: 'calibrator', attributes: [], required: false }
      ],
      where: replacements.cycleId ? { cycleId: replacements.cycleId } : {},
      order: [['createdAt', 'DESC']], limit: 500, raw: true, transaction
    });
  }
}
