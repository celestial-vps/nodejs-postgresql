import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const required = (value, label) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new AppError(400, 'HRIS_FIELD_REQUIRED', `${label} wajib diisi`);
  }
  return value;
};

export function createHrisEmployeeExperienceService({ db = sequelize, idGenerator = randomUUID } = {}) {
  const rows = async (sql, replacements = {}) => {
    const [result] = await db.query(sql, { replacements });
    return result;
  };
  const employeeForUser = async (userId) => {
    const [employee] = await rows('SELECT id FROM hr_employees WHERE user_id = :userId AND status = \'active\'', { userId });
    if (!employee) throw new AppError(404, 'HRIS_EMPLOYEE_NOT_FOUND', 'Profil karyawan aktif tidak ditemukan');
    return employee.id;
  };

  return {
    employeeForUser,
    async directory({ search = '', branchId, status, page = 1, limit = 25 } = {}) {
      const offset = (page - 1) * limit;
      const [data, count] = await Promise.all([
        rows(`SELECT e.id, e.employee_code AS "employeeCode", e.full_name AS "fullName", e.email,
          e.phone, e.department, e.job_title AS "jobTitle", e.employment_type AS "employmentType",
          e.hire_date AS "hireDate", e.employment_end_date AS "employmentEndDate", e.status,
          e.branch_id AS "branchId", m.full_name AS "managerName", p.title AS "positionTitle"
          FROM hr_employees e
          LEFT JOIN LATERAL (
            SELECT assignment.manager_employee_id, assignment.position_id
            FROM hr_employee_assignments assignment
            WHERE assignment.employee_id = e.id
              AND assignment.effective_from <= current_date
              AND (assignment.effective_to IS NULL OR assignment.effective_to >= current_date)
            ORDER BY assignment.effective_from DESC, assignment.created_at DESC
            LIMIT 1
          ) a ON true
          LEFT JOIN hr_employees m ON m.id = a.manager_employee_id
          LEFT JOIN hr_positions p ON p.id = a.position_id
          WHERE (:search = '' OR e.full_name ILIKE :pattern OR e.employee_code ILIKE :pattern OR e.email ILIKE :pattern)
            AND (:branchId IS NULL OR e.branch_id = :branchId) AND (:status IS NULL OR e.status = :status)
          ORDER BY e.full_name LIMIT :limit OFFSET :offset`,
        { search, pattern: `%${search}%`, branchId: branchId || null, status: status || null, limit, offset }),
        rows(`SELECT count(*)::int AS total FROM hr_employees e WHERE
          (:search = '' OR e.full_name ILIKE :pattern OR e.employee_code ILIKE :pattern OR e.email ILIKE :pattern)
          AND (:branchId IS NULL OR e.branch_id = :branchId) AND (:status IS NULL OR e.status = :status)`,
        { search, pattern: `%${search}%`, branchId: branchId || null, status: status || null })
      ]);
      return { data, pagination: { page, limit, total: count[0].total } };
    },
    async colleagues(userId) {
      const employeeId = await employeeForUser(userId);
      return rows(`SELECT id, full_name AS "fullName" FROM hr_employees
        WHERE status = 'active' AND id <> :employeeId ORDER BY full_name`, { employeeId });
    },
    async history(employeeId) {
      return rows(`SELECT h.*, e.employee_code AS "employeeCode", e.full_name AS "employeeName"
        FROM hr_employee_history h JOIN hr_employees e ON e.id = h.employee_id
        WHERE h.employee_id = :employeeId ORDER BY h.effective_date DESC, h.created_at DESC`, { employeeId });
    },
    async addHistory(input, actorId) {
      const employeeId = required(input.employeeId, 'Karyawan');
      const changeType = required(input.changeType, 'Jenis perubahan');
      const reason = required(input.reason, 'Alasan');
      const [result] = await rows(`INSERT INTO hr_employee_history
        (id, employee_id, effective_date, change_type, old_value, new_value, reason, recorded_by)
        VALUES (:id, :employeeId, :effectiveDate, :changeType, :oldValue::jsonb, :newValue::jsonb, :reason, :actorId)
        RETURNING *`, { id: idGenerator(), employeeId, effectiveDate: input.effectiveDate || new Date().toISOString().slice(0, 10),
        changeType, oldValue: JSON.stringify(input.oldValue || {}), newValue: JSON.stringify(input.newValue || {}), reason, actorId });
      return result;
    },
    async contracts(employeeId) {
      return rows(`SELECT c.*, e.employee_code AS "employeeCode", e.full_name AS "employeeName",
        (c.end_date - current_date) AS "daysUntilExpiry"
        FROM hr_employee_contracts c JOIN hr_employees e ON e.id = c.employee_id
        WHERE (:employeeId IS NULL OR c.employee_id = :employeeId)
        ORDER BY c.end_date NULLS LAST`, { employeeId: employeeId || null });
    },
    async createContract(input, actorId) {
      const [result] = await rows(`INSERT INTO hr_employee_contracts
        (id, employee_id, contract_type, start_date, end_date, document_id, reminder_days, notes, created_by)
        VALUES (:id, :employeeId, :contractType, :startDate, :endDate, :documentId, :reminderDays, :notes, :actorId)
        RETURNING *`, { id: idGenerator(), employeeId: required(input.employeeId, 'Karyawan'),
        contractType: required(input.contractType, 'Jenis kontrak'), startDate: required(input.startDate, 'Tanggal mulai'),
        endDate: input.endDate || null, documentId: input.documentId || null,
        reminderDays: input.reminderDays || [60, 30, 7], notes: input.notes || null, actorId });
      return result;
    },
    async contacts(employeeId) {
      return rows(`SELECT * FROM hr_employee_contacts WHERE employee_id = :employeeId ORDER BY is_primary DESC, full_name`, { employeeId });
    },
    async createContact(input, employeeId) {
      const [result] = await rows(`INSERT INTO hr_employee_contacts
        (id, employee_id, contact_type, full_name, relationship, phone, email, birth_date, is_primary)
        VALUES (:id, :employeeId, :contactType, :fullName, :relationship, :phone, :email, :birthDate, :isPrimary) RETURNING *`,
      { id: idGenerator(), employeeId, contactType: required(input.contactType, 'Jenis kontak'),
        fullName: required(input.fullName, 'Nama'), relationship: required(input.relationship, 'Hubungan'),
        phone: input.phone || null, email: input.email || null, birthDate: input.birthDate || null, isPrimary: Boolean(input.isPrimary) });
      return result;
    },
    async myProfileRequests(userId) {
      const employeeId = await employeeForUser(userId);
      return rows('SELECT * FROM hr_profile_change_requests WHERE employee_id = :employeeId ORDER BY created_at DESC', { employeeId });
    },
    async createProfileRequest(userId, input) {
      const employeeId = await employeeForUser(userId);
      if (!input.proposedData || typeof input.proposedData !== 'object' || Array.isArray(input.proposedData)) {
        throw new AppError(400, 'HRIS_PROFILE_DATA_INVALID', 'Data perubahan profil tidak valid');
      }
      const [result] = await rows(`INSERT INTO hr_profile_change_requests (id, employee_id, proposed_data, reason)
        VALUES (:id, :employeeId, :proposedData::jsonb, :reason) RETURNING *`,
      { id: idGenerator(), employeeId, proposedData: JSON.stringify(input.proposedData), reason: required(input.reason, 'Alasan') });
      return result;
    },
    async profileRequests(status = 'pending') {
      return rows(`SELECT r.*, e.employee_code AS "employeeCode", e.full_name AS "employeeName"
        FROM hr_profile_change_requests r JOIN hr_employees e ON e.id = r.employee_id
        WHERE (:status IS NULL OR r.status = :status) ORDER BY r.created_at DESC`, { status: status || null });
    },
    async decideProfileRequest(id, actorId, decision, note = '') {
      if (!['approved', 'rejected'].includes(decision)) throw new AppError(400, 'HRIS_DECISION_INVALID', 'Keputusan tidak valid');
      const [result] = await rows(`UPDATE hr_profile_change_requests SET status = :decision,
        decided_by = :actorId, decision_note = :note, decided_at = now()
        WHERE id = :id AND status = 'pending' RETURNING *`, { id, actorId, decision, note });
      if (!result) throw new AppError(409, 'HRIS_REQUEST_ALREADY_DECIDED', 'Permintaan tidak ada atau sudah diputuskan');
      if (decision === 'approved') {
        const allowed = ['email', 'phone'];
        const values = Object.entries(result.proposed_data || {}).filter(([key]) => allowed.includes(key));
        for (const [key, value] of values) {
          await db.query(`UPDATE hr_employees SET ${key} = :value, updated_at = now() WHERE id = :employeeId`,
            { replacements: { value, employeeId: result.employee_id } });
        }
      }
      return result;
    },
    async serviceRequests(userId, isAdmin = false, status) {
      const employeeId = isAdmin ? null : await employeeForUser(userId);
      return rows(`SELECT t.*, e.employee_code AS "employeeCode", e.full_name AS "employeeName"
        FROM hr_service_requests t JOIN hr_employees e ON e.id = t.employee_id
        WHERE (:employeeId IS NULL OR t.employee_id = :employeeId) AND (:status IS NULL OR t.status = :status)
        ORDER BY t.created_at DESC`, { employeeId, status: status || null });
    },
    async createServiceRequest(userId, input) {
      const employeeId = await employeeForUser(userId);
      const [result] = await rows(`INSERT INTO hr_service_requests (id, employee_id, category, subject, description,priority,sla_hours,due_at)
        VALUES (:id, :employeeId, :category, :subject, :description,'normal',72,now()+interval '72 hours') RETURNING *`, { id: idGenerator(), employeeId,
        category: required(input.category, 'Kategori'), subject: required(input.subject, 'Subjek'),
        description: required(input.description, 'Deskripsi') });
      await rows(`INSERT INTO hr_service_request_history(id,request_id,actor_id,action,after_data)
        VALUES(:id,:requestId,:actorId,'created',:afterData::jsonb)`,{id:idGenerator(),requestId:result.id,actorId:userId,afterData:JSON.stringify(result)});
      return result;
    },
    async updateServiceRequest(id, input, actorId) {
      const [before]=await rows('SELECT * FROM hr_service_requests WHERE id=:id',{id});
      if(!before)throw new AppError(404,'HRIS_REQUEST_NOT_FOUND','Tiket HR tidak ditemukan');
      const priority=['low','normal','high','urgent'].includes(input.priority)?input.priority:null;
      const slaHours=Number.isInteger(Number(input.slaHours))&&Number(input.slaHours)>=1&&Number(input.slaHours)<=8760?Number(input.slaHours):null;
      const [result] = await rows(`UPDATE hr_service_requests SET
        status = COALESCE(:status, status), assigned_to = COALESCE(:assignedTo, assigned_to),
        resolution = COALESCE(:resolution, resolution), priority=COALESCE(:priority,priority),sla_hours=COALESCE(:slaHours,sla_hours),
        due_at=CASE WHEN :slaHours IS NULL THEN due_at ELSE now()+(:slaHours*interval '1 hour') END,
        first_response_at=CASE WHEN first_response_at IS NULL AND (:status IN ('in_progress','resolved','closed') OR :assignedTo IS NOT NULL) THEN now() ELSE first_response_at END,updated_at = now()
        WHERE id = :id RETURNING *`, { id, status: input.status || null, assignedTo: input.assignedTo || null, resolution: input.resolution || null, priority, slaHours });
      if (!result) throw new AppError(404, 'HRIS_REQUEST_NOT_FOUND', 'Tiket HR tidak ditemukan');
      await rows(`INSERT INTO hr_service_request_history(id,request_id,actor_id,action,note,before_data,after_data)
        VALUES(:id,:requestId,:actorId,'updated',:note,:beforeData::jsonb,:afterData::jsonb)`,{id:idGenerator(),requestId:id,actorId:actorId||null,note:input.note||input.resolution||null,
          beforeData:JSON.stringify(before),afterData:JSON.stringify(result)});
      return result;
    },
    async contractsExpiring(days = 60) {
      return rows(`SELECT c.*, e.employee_code AS "employeeCode", e.full_name AS "employeeName", c.end_date - current_date AS "daysUntilExpiry"
        FROM hr_employee_contracts c JOIN hr_employees e ON e.id = c.employee_id
        WHERE c.status = 'active' AND c.end_date BETWEEN current_date AND current_date + :days
        ORDER BY c.end_date`, { days });
    },
    async customFields(entityType = 'employee') {
      return rows(`SELECT id, field_key AS "fieldKey", label, entity_type AS "entityType", value_type AS "valueType",
        options, is_sensitive AS "isSensitive", is_active AS "isActive", created_at AS "createdAt"
        FROM hr_employee_custom_fields WHERE entity_type = :entityType AND is_active = true ORDER BY label`, { entityType });
    },
    async createCustomField(input) {
      const key = String(required(input.fieldKey, 'Kode field')).toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (!/^[a-z][a-z0-9_]{1,79}$/.test(key)) throw new AppError(400, 'HRIS_CUSTOM_FIELD_KEY_INVALID', 'Kode field harus diawali huruf dan berisi huruf, angka, atau garis bawah');
      const [result] = await rows(`INSERT INTO hr_employee_custom_fields
        (id, field_key, label, entity_type, value_type, options, is_sensitive)
        VALUES (:id, :fieldKey, :label, :entityType, :valueType, :options::jsonb, :isSensitive)
        RETURNING id, field_key AS "fieldKey", label, entity_type AS "entityType", value_type AS "valueType", options, is_sensitive AS "isSensitive"`,
      { id: idGenerator(), fieldKey: key, label: required(input.label, 'Label'), entityType: input.entityType || 'employee',
        valueType: required(input.valueType, 'Tipe data'), options: JSON.stringify(input.options || []), isSensitive: Boolean(input.isSensitive) });
      return result;
    },
    async retentionPolicies() {
      return rows(`SELECT id, document_type AS "documentType", retention_months AS "retentionMonths",
        archive_after_exit AS "archiveAfterExit", delete_after_retention AS "deleteAfterRetention", updated_at AS "updatedAt"
        FROM hr_employee_document_retention ORDER BY document_type`);
    },
    async saveRetentionPolicy(input, actorId) {
      const months = Number(input.retentionMonths);
      if (!Number.isInteger(months) || months < 1 || months > 1200) throw new AppError(400, 'HRIS_RETENTION_INVALID', 'Masa retensi harus 1 sampai 1200 bulan');
      const [result] = await rows(`INSERT INTO hr_employee_document_retention
        (id, document_type, retention_months, archive_after_exit, delete_after_retention, updated_by, updated_at)
        VALUES (:id, :documentType, :months, :archiveAfterExit, :deleteAfterRetention, :actorId, now())
        ON CONFLICT (document_type) DO UPDATE SET retention_months = EXCLUDED.retention_months,
          archive_after_exit = EXCLUDED.archive_after_exit, delete_after_retention = EXCLUDED.delete_after_retention,
          updated_by = EXCLUDED.updated_by, updated_at = now()
        RETURNING id, document_type AS "documentType", retention_months AS "retentionMonths",
          archive_after_exit AS "archiveAfterExit", delete_after_retention AS "deleteAfterRetention"`,
      { id: idGenerator(), documentType: required(input.documentType, 'Jenis dokumen'), months,
        archiveAfterExit: input.archiveAfterExit !== false, deleteAfterRetention: Boolean(input.deleteAfterRetention), actorId });
      return result;
    },
    async myPolicyAcknowledgements(userId) {
      const employeeId = await employeeForUser(userId);
      return rows(`SELECT policy_key AS "policyKey", version, acknowledged_at AS "acknowledgedAt"
        FROM hr_policy_acknowledgements WHERE employee_id = :employeeId ORDER BY acknowledged_at DESC`, { employeeId });
    },
    async acknowledgePolicy(userId, input) {
      const employeeId = await employeeForUser(userId);
      const [result] = await rows(`INSERT INTO hr_policy_acknowledgements (id, employee_id, policy_key, version)
        VALUES (:id, :employeeId, :policyKey, :version)
        ON CONFLICT (employee_id, policy_key, version) DO UPDATE SET acknowledged_at = now()
        RETURNING policy_key AS "policyKey", version, acknowledged_at AS "acknowledgedAt"`,
      { id: idGenerator(), employeeId, policyKey: required(input.policyKey, 'Kode kebijakan'), version: required(input.version, 'Versi kebijakan') });
      return result;
    },
    async createRecognition(userId, input) {
      const fromEmployeeId = await employeeForUser(userId);
      const [result] = await rows(`INSERT INTO hr_employee_recognitions
        (id, from_employee_id, to_employee_id, title, message, visibility)
        VALUES (:id, :fromEmployeeId, :toEmployeeId, :title, :message, :visibility)
        RETURNING id, to_employee_id AS "toEmployeeId", title, message, visibility, created_at AS "createdAt"`,
      { id: idGenerator(), fromEmployeeId, toEmployeeId: required(input.toEmployeeId, 'Penerima'),
        title: required(input.title, 'Judul'), message: required(input.message, 'Pesan'), visibility: input.visibility || 'team' });
      return result;
    },
    async recognitions() {
      return rows(`SELECT r.id, a.full_name AS "fromName", b.full_name AS "toName", r.title, r.message,
        r.visibility, r.created_at AS "createdAt" FROM hr_employee_recognitions r
        JOIN hr_employees a ON a.id = r.from_employee_id JOIN hr_employees b ON b.id = r.to_employee_id
        ORDER BY r.created_at DESC LIMIT 100`);
    }
  };
}

export const hrisEmployeeExperienceService = createHrisEmployeeExperienceService();
