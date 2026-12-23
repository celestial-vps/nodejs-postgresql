import { sequelize } from '../config/database.js';
import { Op, fn, col, literal } from 'sequelize';
import { HREmployee, HREmployeeHistory, HREmployeeContact, HRProfileChangeRequest, HRServiceRequestHistory, HRServiceRequest, HREmployeeCustomField, HREmployeeDocumentRetention, HRPolicyAcknowledgement, HREmployeeRecognition, HREmployeeContract, HRPosition } from '../config/models.js';
import { fromJsonText, insertReturning, updateReturning, upsertReturning, columnAliases, columnAttributes } from './model-rows.js';
import { currentAssignments, latestAssignmentByEmployee } from './hris-assignment-rows.js';
/**
 * SQL of hris-employee-experience-service.js, moved here unchanged. Each method runs one statement through the same helper
 * the service used before; methods are named after the service method that uses them.
 */
export class HrisEmployeeExperienceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  employeeForUser(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id'], where: { userId: params.userId, status: 'active' }, raw: true, transaction });
  }
  /** Employee directory page with each employee's current manager and position (latest assignment in effect today). */
  async offsetEmployees(params = {}, transaction = undefined) {
    const where = {};
    if (params.search) where[Op.or] = ['fullName', 'employeeCode', 'email'].map((attribute) => ({ [attribute]: { [Op.iLike]: params.pattern } }));
    if (params.branchId != null) where.branchId = params.branchId;
    if (params.status != null) where.status = params.status;
    const employees = await HREmployee.findAll({
      attributes: ['id', 'employeeCode', 'fullName', 'email', 'phone', 'department', 'jobTitle', 'employmentType', 'hireDate', 'employmentEndDate', 'status', 'branchId'],
      where, order: [['fullName', 'ASC']], limit: params.limit, offset: params.offset, raw: true, transaction
    });
    if (!employees.length) return [];
    const latest = latestAssignmentByEmployee(await currentAssignments({ employeeIds: employees.map((employee) => employee.id), transaction }));
    const managerIds = [...new Set([...latest.values()].map((assignment) => assignment.managerEmployeeId).filter(Boolean))];
    const positionIds = [...new Set([...latest.values()].map((assignment) => assignment.positionId).filter(Boolean))];
    const managers = new Map(managerIds.length ? (await HREmployee.findAll({ attributes: ['id', 'fullName'], where: { id: { [Op.in]: managerIds } }, raw: true, transaction }))
      .map((row) => [row.id, row.fullName]) : []);
    const positions = new Map(positionIds.length ? (await HRPosition.findAll({ attributes: ['id', 'title'], where: { id: { [Op.in]: positionIds } }, raw: true, transaction }))
      .map((row) => [row.id, row.title]) : []);
    return employees.map((employee) => {
      const assignment = latest.get(employee.id);
      return { ...employee, managerName: managers.get(assignment?.managerEmployeeId) ?? null, positionTitle: positions.get(assignment?.positionId) ?? null };
    });
  }
  async offsetEmployees2(...args) {
    const [params = {}, transaction = undefined] = args;
    return [{ total: await HREmployee.count({ where: this.directoryWhere(params), transaction }) }];
  }
  colleagues(params = {}, transaction = undefined) {
    return HREmployee.findAll({ attributes: ['id', 'fullName'], where: { status: 'active', id: { [Op.ne]: params.employeeId } }, order: [['fullName', 'ASC']], raw: true, transaction });
  }
  history(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.withEmployee(HREmployeeHistory, { where: { employeeId: params.employeeId }, order: [['effectiveDate', 'DESC'], ['createdAt', 'DESC']] }, transaction);
  }
  addHistory(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeHistory, { id: params.id, employeeId: params.employeeId, effectiveDate: params.effectiveDate, changeType: params.changeType, oldValue: fromJsonText(params.oldValue), newValue: fromJsonText(params.newValue), reason: params.reason, recordedBy: params.actorId }, { transaction }, ['id', ['employeeId', 'employee_id'], ['effectiveDate', 'effective_date'], ['changeType', 'change_type'], ['oldValue', 'old_value'], ['newValue', 'new_value'], 'reason', ['recordedBy', 'recorded_by'], ['createdAt', 'created_at']]);
  }
  contracts(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.withEmployee(HREmployeeContract, {
      where: params.employeeId == null ? {} : { employeeId: params.employeeId },
      order: [['endDate', 'ASC NULLS LAST']],
      extra: [this.daysUntilExpiry()]
    }, transaction);
  }
  createContract(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(HREmployeeContract, {
      id: params.id, employeeId: params.employeeId, contractType: params.contractType, startDate: params.startDate, endDate: params.endDate,
      documentId: params.documentId, reminderDays: params.reminderDays, notes: params.notes, createdBy: params.actorId
    }, { transaction }, columnAliases(HREmployeeContract));
  }
  contacts(params = {}, transaction = undefined) {
    return HREmployeeContact.findAll({ attributes: ['id', ['employee_id', 'employee_id'], ['contact_type', 'contact_type'], ['full_name', 'full_name'], 'relationship', 'phone', 'email', ['birth_date', 'birth_date'], ['is_primary', 'is_primary'], ['created_at', 'created_at']], where: { employeeId: params.employeeId }, order: [['isPrimary', 'DESC'], ['fullName', 'ASC']], raw: true, transaction });
  }
  createContact(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeContact, { id: params.id, employeeId: params.employeeId, contactType: params.contactType, fullName: params.fullName, relationship: params.relationship, phone: params.phone, email: params.email, birthDate: params.birthDate, isPrimary: params.isPrimary }, { transaction }, ['id', ['employeeId', 'employee_id'], ['contactType', 'contact_type'], ['fullName', 'full_name'], 'relationship', 'phone', 'email', ['birthDate', 'birth_date'], ['isPrimary', 'is_primary'], ['createdAt', 'created_at']]);
  }
  myProfileRequests(params = {}, transaction = undefined) {
    return HRProfileChangeRequest.findAll({ attributes: ['id', ['employee_id', 'employee_id'], ['proposed_data', 'proposed_data'], 'reason', 'status', ['decided_by', 'decided_by'], ['decision_note', 'decision_note'], ['decided_at', 'decided_at'], ['created_at', 'created_at']], where: { employeeId: params.employeeId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  createProfileRequest(params = {}, transaction = undefined) {
    return insertReturning(HRProfileChangeRequest, { id: params.id, employeeId: params.employeeId, proposedData: fromJsonText(params.proposedData), reason: params.reason }, { transaction }, ['id', ['employeeId', 'employee_id'], ['proposedData', 'proposed_data'], 'reason', 'status', ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['decidedAt', 'decided_at'], ['createdAt', 'created_at']]);
  }
  profileRequests(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.withEmployee(HRProfileChangeRequest, { where: params.status == null ? {} : { status: params.status }, order: [['createdAt', 'DESC']] }, transaction);
  }
  decideProfileRequest(params = {}, transaction = undefined) {
    return updateReturning(HRProfileChangeRequest, { status: params.decision, decidedBy: params.actorId, decisionNote: params.note, decidedAt: fn('now') }, { where: { id: params.id, status: 'pending' }, transaction }, ['id', ['employeeId', 'employee_id'], ['proposedData', 'proposed_data'], 'reason', 'status', ['decidedBy', 'decided_by'], ['decisionNote', 'decision_note'], ['decidedAt', 'decided_at'], ['createdAt', 'created_at']]);
  }
  serviceRequests(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.withEmployee(HRServiceRequest, {
      where: { ...(params.employeeId == null ? {} : { employeeId: params.employeeId }), ...(params.status == null ? {} : { status: params.status }) },
      order: [['createdAt', 'DESC']]
    }, transaction);
  }
  /** New requests are normal priority with a 72-hour SLA. */
  createServiceRequestInsertServiceRequests(...args) {
    const [params = {}, transaction = undefined] = args;
    return insertReturning(HRServiceRequest, {
      id: params.id, employeeId: params.employeeId, category: params.category, subject: params.subject, description: params.description,
      priority: 'normal', slaHours: 72, dueAt: literal("now() + interval '72 hours'")
    }, { transaction }, columnAliases(HRServiceRequest));
  }
  createServiceRequestInsertServiceRequestHistory(params = {}, transaction = undefined) {
    return HRServiceRequestHistory.create({ id: params.id, requestId: params.requestId, actorId: params.actorId, action: 'created', afterData: fromJsonText(params.afterData) }, { transaction });
  }
  updateServiceRequestServiceRequests(params = {}, transaction = undefined) {
    return HRServiceRequest.findAll({ attributes: ['id', ['employee_id', 'employee_id'], 'category', 'subject', 'description', 'status', ['assigned_to', 'assigned_to'], 'resolution', ['created_at', 'created_at'], ['updated_at', 'updated_at'], 'priority', ['sla_hours', 'sla_hours'], ['first_response_at', 'first_response_at'], ['due_at', 'due_at']], where: { id: params.id }, raw: true, transaction });
  }
  /**
   * Partial update (null keeps a field). A new SLA restarts the deadline from now; the first assignment or a move to
   * in_progress/resolved/closed stamps the first response once.
   */
  updateServiceRequestUpdateServiceRequests(...args) {
    const [params = {}, transaction = undefined] = args;
    const responded = ['in_progress', 'resolved', 'closed'].includes(params.status) || params.assignedTo != null;
    return updateReturning(HRServiceRequest, {
      ...(params.status != null ? { status: params.status } : {}),
      ...(params.assignedTo != null ? { assignedTo: params.assignedTo } : {}),
      ...(params.resolution != null ? { resolution: params.resolution } : {}),
      ...(params.priority != null ? { priority: params.priority } : {}),
      ...(params.slaHours != null ? {
        slaHours: params.slaHours,
        dueAt: literal(`now() + (${sequelize.escape(String(params.slaHours))}::integer * interval '1 hour')`)
      } : {}),
      ...(responded ? { firstResponseAt: fn('COALESCE', col('first_response_at'), fn('now')) } : {})
    }, { where: { id: params.id }, transaction }, columnAliases(HRServiceRequest));
  }
  updateServiceRequestInsertServiceRequestHistory(params = {}, transaction = undefined) {
    return HRServiceRequestHistory.create({ id: params.id, requestId: params.requestId, actorId: params.actorId, action: 'updated', note: params.note, beforeData: fromJsonText(params.beforeData), afterData: fromJsonText(params.afterData) }, { transaction });
  }
  contractsExpiring(...args) {
    const [params = {}, transaction = undefined] = args;
    return this.withEmployee(HREmployeeContract, {
      where: {
        status: 'active',
        endDate: { [Op.between]: [literal('current_date'), literal(`current_date + ${sequelize.escape(String(params.days))}::integer`)] }
      },
      order: [['endDate', 'ASC']],
      extra: [this.daysUntilExpiry()]
    }, transaction);
  }
  customFields(params = {}, transaction = undefined) {
    return HREmployeeCustomField.findAll({ attributes: ['id', 'fieldKey', 'label', 'entityType', 'valueType', 'options', 'isSensitive', 'isActive', 'createdAt'], where: { entityType: params.entityType, isActive: true }, order: [['label', 'ASC']], raw: true, transaction });
  }
  createCustomField(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeCustomField, { id: params.id, fieldKey: params.fieldKey, label: params.label, entityType: params.entityType, valueType: params.valueType, options: fromJsonText(params.options), isSensitive: params.isSensitive }, { transaction }, ['id', 'fieldKey', 'label', 'entityType', 'valueType', 'options', 'isSensitive']);
  }
  retentionPolicies(params = {}, transaction = undefined) {
    return HREmployeeDocumentRetention.findAll({ attributes: ['id', 'documentType', 'retentionMonths', 'archiveAfterExit', 'deleteAfterRetention', 'updatedAt'], order: [['documentType', 'ASC']], raw: true, transaction });
  }
  saveRetentionPolicy(params = {}, transaction = undefined) {
    return upsertReturning(HREmployeeDocumentRetention, { id: params.id, documentType: params.documentType, retentionMonths: params.months, archiveAfterExit: params.archiveAfterExit, deleteAfterRetention: params.deleteAfterRetention, updatedBy: params.actorId }, ['documentType'], ['retentionMonths', 'archiveAfterExit', 'deleteAfterRetention', 'updatedBy'], { transaction }, ['id', 'documentType', 'retentionMonths', 'archiveAfterExit', 'deleteAfterRetention']);
  }
  myPolicyAcknowledgements(params = {}, transaction = undefined) {
    return HRPolicyAcknowledgement.findAll({ attributes: ['policyKey', 'version', 'acknowledgedAt'], where: { employeeId: params.employeeId }, order: [['acknowledgedAt', 'DESC']], raw: true, transaction });
  }
  /** Acknowledging the same policy version again refreshes its time. */
  acknowledgePolicy(...args) {
    const [params = {}, transaction = undefined] = args;
    return upsertReturning(HRPolicyAcknowledgement, {
      id: params.id, employeeId: params.employeeId, policyKey: params.policyKey, version: params.version, acknowledgedAt: fn('now')
    }, ['employeeId', 'policyKey', 'version'], ['acknowledgedAt'], { transaction }, ['policyKey', 'version', 'acknowledgedAt']);
  }
  createRecognition(params = {}, transaction = undefined) {
    return insertReturning(HREmployeeRecognition, { id: params.id, fromEmployeeId: params.fromEmployeeId, toEmployeeId: params.toEmployeeId, title: params.title, message: params.message, visibility: params.visibility }, { transaction }, ['id', 'toEmployeeId', 'title', 'message', 'visibility', 'createdAt']);
  }
  recognitions(...args) {
    const [, transaction = undefined] = args;
    return HREmployeeRecognition.findAll({
      attributes: ['id', [col('sender.full_name'), 'fromName'], [col('recipient.full_name'), 'toName'], 'title', 'message', 'visibility', 'createdAt'],
      include: [
        { model: HREmployee, as: 'sender', attributes: [], required: true },
        { model: HREmployee, as: 'recipient', attributes: [], required: true }
      ],
      order: [['createdAt', 'DESC']],
      limit: 100,
      raw: true,
      transaction
    });
  }
  /** Sets one approved self-service profile field (`email` or `phone`) of the employee. */
  async statement(params = {}, transaction = undefined) {
    if (!['email', 'phone'].includes(params.field)) throw new Error(`Unsupported profile field: ${params.field}`);
    const [rowCount] = await HREmployee.update({ [params.field]: params.value }, { where: { id: params.employeeId }, transaction });
    return [[], { rowCount }];
  }
  /** `(:search = '' OR name/code/email ILIKE :pattern) AND optional branch and status`, shared by the directory and its count. */
  directoryWhere(params) {
    return {
      ...(params.search ? { [Op.or]: [{ fullName: { [Op.iLike]: params.pattern } }, { employeeCode: { [Op.iLike]: params.pattern } }, { email: { [Op.iLike]: params.pattern } }] } : {}),
      ...(params.branchId == null ? {} : { branchId: params.branchId }),
      ...(params.status == null ? {} : { status: params.status })
    };
  }
  /** Every column of an employee-owned row plus the employee's code and name (camelCase aliases). */
  withEmployee(model, { where = {}, order, extra = [] } = {}, transaction = undefined) {
    return model.findAll({
      attributes: [...columnAttributes(model), [col('employee.employee_code'), 'employeeCode'], [col('employee.full_name'), 'employeeName'], ...extra],
      include: [{ model: HREmployee, as: 'employee', attributes: [], required: true }],
      where,
      order,
      raw: true,
      transaction
    });
  }
  /** Days from today to the contract end (null without an end date). */
  daysUntilExpiry() {
    return [literal('"HREmployeeContract"."end_date" - current_date'), 'daysUntilExpiry'];
  }
}
