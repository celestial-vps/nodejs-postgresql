import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { HrisEmployeeExperienceRepository } from '../repositories/hris-employee-experience-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const required = (value, label) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new AppError(400, 'HRIS_FIELD_REQUIRED', `${label} wajib diisi`);
  }
  return value;
};

export function createHrisEmployeeExperienceService({ db, idGenerator = randomUUID } = {}) {
  const sqlRepository = new HrisEmployeeExperienceRepository(db);
  const transactionManager = new TransactionManager(db);
  const employeeForUser = async (userId) => {
    const [employee] = await sqlRepository.employeeForUser({ userId });
    if (!employee) throw new AppError(404, 'HRIS_EMPLOYEE_NOT_FOUND', 'Profil karyawan aktif tidak ditemukan');
    return employee.id;
  };

  return {
    employeeForUser,
    async directory({ search = '', branchId, status, page = 1, limit = 25 } = {}) {
      const offset = (page - 1) * limit;
      const [data, count] = await Promise.all([
        sqlRepository.offsetEmployees({ search, pattern: `%${search}%`, branchId: branchId || null, status: status || null, limit, offset }),
        sqlRepository.offsetEmployees2({ search, pattern: `%${search}%`, branchId: branchId || null, status: status || null })
      ]);
      return { data, pagination: { page, limit, total: count[0].total } };
    },
    async colleagues(userId) {
      const employeeId = await employeeForUser(userId);
      return sqlRepository.colleagues({ employeeId });
    },
    async history(employeeId) {
      return sqlRepository.history({ employeeId });
    },
    async addHistory(input, actorId) {
      const employeeId = required(input.employeeId, 'Karyawan');
      const changeType = required(input.changeType, 'Jenis perubahan');
      const reason = required(input.reason, 'Alasan');
      const [result] = await sqlRepository.addHistory({ id: idGenerator(), employeeId, effectiveDate: input.effectiveDate || new Date().toISOString().slice(0, 10),
        changeType, oldValue: JSON.stringify(input.oldValue || {}), newValue: JSON.stringify(input.newValue || {}), reason, actorId });
      return result;
    },
    async contracts(employeeId) {
      return sqlRepository.contracts({ employeeId: employeeId || null });
    },
    async createContract(input, actorId) {
      const [result] = await sqlRepository.createContract({ id: idGenerator(), employeeId: required(input.employeeId, 'Karyawan'),
        contractType: required(input.contractType, 'Jenis kontrak'), startDate: required(input.startDate, 'Tanggal mulai'),
        endDate: input.endDate || null, documentId: input.documentId || null,
        reminderDays: input.reminderDays || [60, 30, 7], notes: input.notes || null, actorId });
      return result;
    },
    async contacts(employeeId) {
      return sqlRepository.contacts({ employeeId });
    },
    async createContact(input, employeeId) {
      const [result] = await sqlRepository.createContact({ id: idGenerator(), employeeId, contactType: required(input.contactType, 'Jenis kontak'),
        fullName: required(input.fullName, 'Nama'), relationship: required(input.relationship, 'Hubungan'),
        phone: input.phone || null, email: input.email || null, birthDate: input.birthDate || null, isPrimary: Boolean(input.isPrimary) });
      return result;
    },
    async myProfileRequests(userId) {
      const employeeId = await employeeForUser(userId);
      return sqlRepository.myProfileRequests({ employeeId });
    },
    async createProfileRequest(userId, input) {
      const employeeId = await employeeForUser(userId);
      if (!input.proposedData || typeof input.proposedData !== 'object' || Array.isArray(input.proposedData)) {
        throw new AppError(400, 'HRIS_PROFILE_DATA_INVALID', 'Data perubahan profil tidak valid');
      }
      const [result] = await sqlRepository.createProfileRequest({ id: idGenerator(), employeeId, proposedData: JSON.stringify(input.proposedData), reason: required(input.reason, 'Alasan') });
      return result;
    },
    async profileRequests(status = 'pending') {
      return sqlRepository.profileRequests({ status: status || null });
    },
    async decideProfileRequest(id, actorId, decision, note = '') { return transactionManager.run(async (transaction) => {
      if (!['approved', 'rejected'].includes(decision)) throw new AppError(400, 'HRIS_DECISION_INVALID', 'Keputusan tidak valid');
      const [result] = await sqlRepository.decideProfileRequest({ id, actorId, decision, note }, transaction);
      if (!result) throw new AppError(409, 'HRIS_REQUEST_ALREADY_DECIDED', 'Permintaan tidak ada atau sudah diputuskan');
      if (decision === 'approved') {
        const allowed = ['email', 'phone'];
        const values = Object.entries(result.proposed_data || {}).filter(([key]) => allowed.includes(key));
        for (const [key, value] of values) {
          await sqlRepository.statement({ field: key, value, employeeId: result.employee_id }, transaction);
        }
      }
      return result;
    }); },
    async serviceRequests(userId, isAdmin = false, status) {
      const employeeId = isAdmin ? null : await employeeForUser(userId);
      return sqlRepository.serviceRequests({ employeeId, status: status || null });
    },
    async createServiceRequest(userId, input) { return transactionManager.run(async (transaction) => {
      const employeeId = await employeeForUser(userId);
      const [result] = await sqlRepository.createServiceRequestInsertServiceRequests({ id: idGenerator(), employeeId,
        category: required(input.category, 'Kategori'), subject: required(input.subject, 'Subjek'),
        description: required(input.description, 'Deskripsi') }, transaction);
      await sqlRepository.createServiceRequestInsertServiceRequestHistory({id:idGenerator(),requestId:result.id,actorId:userId,afterData:JSON.stringify(result)}, transaction);
      return result;
    }); },
    async updateServiceRequest(id, input, actorId) { return transactionManager.run(async (transaction) => {
      const [before]=await sqlRepository.updateServiceRequestServiceRequests({id}, transaction);
      if(!before)throw new AppError(404,'HRIS_REQUEST_NOT_FOUND','Tiket HR tidak ditemukan');
      const priority=['low','normal','high','urgent'].includes(input.priority)?input.priority:null;
      const slaHours=Number.isInteger(Number(input.slaHours))&&Number(input.slaHours)>=1&&Number(input.slaHours)<=8760?Number(input.slaHours):null;
      const [result] = await sqlRepository.updateServiceRequestUpdateServiceRequests({ id, status: input.status || null, assignedTo: input.assignedTo || null, resolution: input.resolution || null, priority, slaHours }, transaction);
      if (!result) throw new AppError(404, 'HRIS_REQUEST_NOT_FOUND', 'Tiket HR tidak ditemukan');
      await sqlRepository.updateServiceRequestInsertServiceRequestHistory({id:idGenerator(),requestId:id,actorId:actorId||null,note:input.note||input.resolution||null,
          beforeData:JSON.stringify(before),afterData:JSON.stringify(result)}, transaction);
      return result;
    }); },
    async contractsExpiring(days = 60) {
      return sqlRepository.contractsExpiring({ days });
    },
    async customFields(entityType = 'employee') {
      return sqlRepository.customFields({ entityType });
    },
    async createCustomField(input) {
      const key = String(required(input.fieldKey, 'Kode field')).toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (!/^[a-z][a-z0-9_]{1,79}$/.test(key)) throw new AppError(400, 'HRIS_CUSTOM_FIELD_KEY_INVALID', 'Kode field harus diawali huruf dan berisi huruf, angka, atau garis bawah');
      const [result] = await sqlRepository.createCustomField({ id: idGenerator(), fieldKey: key, label: required(input.label, 'Label'), entityType: input.entityType || 'employee',
        valueType: required(input.valueType, 'Tipe data'), options: JSON.stringify(input.options || []), isSensitive: Boolean(input.isSensitive) });
      return result;
    },
    async retentionPolicies() {
      return sqlRepository.retentionPolicies();
    },
    async saveRetentionPolicy(input, actorId) {
      const months = Number(input.retentionMonths);
      if (!Number.isInteger(months) || months < 1 || months > 1200) throw new AppError(400, 'HRIS_RETENTION_INVALID', 'Masa retensi harus 1 sampai 1200 bulan');
      const [result] = await sqlRepository.saveRetentionPolicy({ id: idGenerator(), documentType: required(input.documentType, 'Jenis dokumen'), months,
        archiveAfterExit: input.archiveAfterExit !== false, deleteAfterRetention: Boolean(input.deleteAfterRetention), actorId });
      return result;
    },
    async myPolicyAcknowledgements(userId) {
      const employeeId = await employeeForUser(userId);
      return sqlRepository.myPolicyAcknowledgements({ employeeId });
    },
    async acknowledgePolicy(userId, input) {
      const employeeId = await employeeForUser(userId);
      const [result] = await sqlRepository.acknowledgePolicy({ id: idGenerator(), employeeId, policyKey: required(input.policyKey, 'Kode kebijakan'), version: required(input.version, 'Versi kebijakan') });
      return result;
    },
    async createRecognition(userId, input) {
      const fromEmployeeId = await employeeForUser(userId);
      const [result] = await sqlRepository.createRecognition({ id: idGenerator(), fromEmployeeId, toEmployeeId: required(input.toEmployeeId, 'Penerima'),
        title: required(input.title, 'Judul'), message: required(input.message, 'Pesan'), visibility: input.visibility || 'team' });
      return result;
    },
    async recognitions() {
      return sqlRepository.recognitions();
    }
  };
}

export const hrisEmployeeExperienceService = createHrisEmployeeExperienceService();
