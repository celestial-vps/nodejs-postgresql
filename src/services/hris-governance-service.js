import { randomUUID } from 'node:crypto';
import { HrisGovernanceRepository } from '../repositories/hris-governance-repository.js';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
const OFFER_STATUSES = ['draft', 'pending_approval', 'approved', 'sent_manually', 'accepted', 'declined', 'withdrawn'];

const TYPES = new Set([
  'vacant_position','employment_status_change','probation_review','document_archive','schedule_swap','shift_rotation',
  'leave_cover','recruitment_request','interview_scorecard','interview_schedule','candidate_pool','onboarding_task',
  'onboarding_survey','mentor_assignment','performance_goal','performance_cycle','self_review','peer_feedback','one_on_one',
  'performance_improvement','talent_review','succession_plan','career_path','training_resource','learning_record',
  'engagement_survey','survey_response','suggestion','announcement','policy_version','faq','whistle_report','employee_relations_case',
  'offboarding_task','asset_return','exit_interview','access_revocation','sensitive_access_request','internal_form','profile_validation',
  'organization_simulation','structure_review','span_review','layer_review','position_rotation','temporary_assignment',
  'internal_mobility','internal_candidate_match','cross_branch_transfer','role_tenure_review','level_equity_review','critical_position',
  'successor_plan','career_plan','availability_schedule','remote_work','temporary_location','weekly_hours_review','schedule_change',
  'overtime_limit','part_time_availability','holiday_exception','attendance_conformance','workplace_incident','incident_investigation',
  'ppe_assignment','health_check','work_restriction','absence_review','offer_approval','candidate_comparison','reference_check',
  'recruitment_source','funnel_analysis','opening_closure','reboarding','onboarding_commitment','probation_reminder','kpi_indicator',
  'kpi_weight','performance_reminder','target_change','evaluation_response','calibration','achievement','annual_learning_plan',
  'internal_class','training_attendance','training_evaluation','certificate_reimbursement','award_nomination','pulse_survey',
  'survey_follow_up','scheduled_announcement','announcement_ack','faq_version','ticket_category','ticket_sla','ticket_escalation',
  'ticket_note','conflict_declaration','internal_obligation','hr_template','data_quality_task'
]);
const DECISIONS = new Set(['approved','rejected','resolved','closed','in_progress','active','completed','cancelled','revoked']);

export function createHrisGovernanceService({ db, idGenerator = randomUUID } = {}) {
  const repository = new HrisGovernanceRepository(db);
  const transactionManager = new TransactionManager(db);
  const employeeForUser = async (userId) => {
    const [employee] = await repository.employeeForUser({ userId });
    if (!employee) throw new AppError(404, 'HRIS_EMPLOYEE_NOT_FOUND', 'Profil karyawan tidak ditemukan');
    return employee.id;
  };
  const audit = (actorId, action, type, id, beforeData, afterData, transaction) => repository.audit({ id:idGenerator(), actorId:actorId||null, action, type, recordId:id||null,
    beforeData:beforeData==null?null:JSON.stringify(beforeData), afterData:afterData==null?null:JSON.stringify(afterData) }, transaction);
  return {
    async jobCatalog() {
      const [levels,families,competencies,positions]=await Promise.all([
        repository.jobCatalogJobLevels(), repository.jobCatalogJobFamilies(),
        repository.jobCatalogCompetencies(),
        repository.jobCatalogPositions()
      ]); return {levels,families,competencies,positions};
    },
    async saveJobLevel(input) {
      const [row]=await repository.saveJobLevel({id:idGenerator(),code:input.code,name:input.name,rank:Number(input.rank),description:input.description||null}); return row;
    },
    async saveJobFamily(input) {
      const [row]=await repository.saveJobFamily({id:idGenerator(),code:input.code,name:input.name,description:input.description||null}); return row;
    },
    async saveCompetency(input) {
      const [row]=await repository.saveCompetency({id:idGenerator(),code:input.code,name:input.name,category:input.category||'general',description:input.description||null}); return row;
    },
    async setPositionCompetencies(positionId, competencies) {
      if(!Array.isArray(competencies)||competencies.length>100||competencies.some(item=>!item.competencyId||Number(item.requiredLevel)<1||Number(item.requiredLevel)>5))throw new AppError(400,'HRIS_COMPETENCY_MATRIX_INVALID','Matriks kompetensi harus berisi level 1 sampai 5');
      await repository.setPositionCompetenciesDelete({positionId});
      for (const item of competencies) await repository.setPositionCompetenciesInsert({positionId,competencyId:item.competencyId,level:Number(item.requiredLevel)});
      return this.jobCatalog();
    },
    async assessCompetency(input, actorId) {
      const employeeId=input.employeeId || await employeeForUser(actorId);
      const [row]=await repository.assessCompetency({id:idGenerator(),employeeId,competencyId:input.competencyId,level:Number(input.level),actorId,evidence:input.evidence||null});
      await audit(actorId,'assess','employee_competency',row.id,null,row); return row;
    },
    async competencyGaps() { return repository.competencyGaps(); },
    async workCalendars(branchId, from, to) { return repository.workCalendars({branchId:branchId||null,from,to}); },
    async saveWorkCalendar(input) { if(!input.date||!input.name||!input.timezone)throw new AppError(400,'HRIS_CALENDAR_INVALID','Tanggal, nama, dan zona waktu wajib diisi');const [row]=await repository.saveWorkCalendar({id:idGenerator(),branchId:input.branchId||null,date:input.date,name:input.name,working:Boolean(input.isWorkingDay),timezone:input.timezone||'Asia/Jakarta',startTime:input.startTime||null,endTime:input.endTime||null});return row; },
    async saveWorkPattern(input, actorId) { const [row]=await repository.saveWorkPattern({id:idGenerator(),code:input.code,name:input.name,rules:JSON.stringify(input.rules||{}),department:input.department||null,jobTitle:input.jobTitle||null,actorId});return row; },
    async listWorkPatterns() { return repository.listWorkPatterns(); },
    async assignWorkPattern(input,actorId) { const [row]=await repository.assignWorkPattern({id:idGenerator(),employeeId:input.employeeId,patternId:input.workPatternId,from:input.effectiveFrom,to:input.effectiveTo||null,actorId});
      await audit(actorId,'assign','work_pattern',row.id,null,row);return row; },
    async employeeWorkPatterns(employeeId) { return repository.employeeWorkPatterns({employeeId}); },
    async requestAttendanceAdjustment(input, actorId) { const employeeId=input.employeeId||await employeeForUser(actorId); const [row]=await repository.requestAttendanceAdjustment({id:idGenerator(),employeeId,attendanceId:input.attendanceId||null,checkIn:input.checkIn||null,checkOut:input.checkOut||null,reason:input.reason,actorId});return row; },
    async attendanceAdjustments(status='pending') { return repository.attendanceAdjustments({status}); },
    async decideAttendanceAdjustment(id,decision,actorId,note) { return transactionManager.run(async (transaction) => { if(!['approved','rejected'].includes(decision)) throw new AppError(400,'HRIS_DECISION_INVALID','Keputusan tidak valid');
      const [row]=await repository.decideAttendanceAdjustment({id,decision,actorId,note:note||null}, transaction); if(!row) throw new AppError(404,'HRIS_ATTENDANCE_REQUEST_NOT_FOUND','Permintaan tidak ditemukan atau pemohon tidak dapat menyetujui permintaannya sendiri');
      if(decision==='approved'&&row.attendance_id) await repository.applyAttendanceCorrection({checkIn:row.proposed_check_in,checkOut:row.proposed_check_out,
          actorId,note:row.reason,attendanceId:row.attendance_id,employeeId:row.employee_id}, transaction); return row; }); },
    async createTeamLeaveBlock(input,actorId) { const [row]=await repository.createTeamLeaveBlock({id:idGenerator(),branchId:input.branchId||null,department:input.department||null,startsOn:input.startsOn,endsOn:input.endsOn,name:input.name,actorId}); return row; },
    async teamLeaveBlocks(from,to) { return repository.teamLeaveBlocks({from,to}); },
    async saveCarryoverRule(input) { const [row]=await repository.saveCarryoverRule({id:idGenerator(),policyId:input.leavePolicyId,maxDays:Number(input.maxDays),expiryMonths:Number(input.expiryMonths)});return row; },
    async carryoverRules() { return repository.carryoverRules(); },
    async organizationOverview() {
      const [leaders,depth,tenure,levels]=await Promise.all([
        repository.listManagerSpans(),
        repository.organizationDepth(),
        repository.roleTenure(),
        repository.positionLevels()
      ]);
      return {managerSpan:leaders,organizationDepth:depth[0],roleTenure:tenure,positionLevels:levels};
    },
    async simulateOrganization(input) {
      const changes=Array.isArray(input.changes)?input.changes:[];
      if(changes.length>500) throw new AppError(400,'HRIS_SIMULATION_TOO_LARGE','Simulasi dibatasi maksimal 500 perubahan');
      const current=await repository.simulateOrganization();
      const projected=current.map(item=>({...item}));
      for(const change of changes) { const person=projected.find(row=>row.id===change.employeeId); if(!person) throw new AppError(404,'HRIS_EMPLOYEE_NOT_FOUND','Karyawan simulasi tidak ditemukan');
        for(const key of ['manager_employee_id','department','branch_id','org_unit_id','position_id']) if(change[key]!==undefined) person[key]=change[key]; }
      const span=new Map(); for(const person of projected) if(person.manager_employee_id) span.set(person.manager_employee_id,(span.get(person.manager_employee_id)||0)+1);
      return {headcount:projected.length,changed:changes.length,projectedManagerSpans:[...span.entries()].map(([managerId,directReports])=>({managerId,directReports})).sort((a,b)=>b.directReports-a.directReports),
        affectedEmployees:projected.filter((row,index)=>JSON.stringify(row)!==JSON.stringify(current[index])).map(({id,employee_code,department,branch_id,manager_employee_id,org_unit_id,position_id})=>({id,employee_code,department,branch_id,manager_employee_id,org_unit_id,position_id}))};
    },
    async saveOrganizationSnapshot(input,actorId) { const snapshot=input.snapshot||{employees:await this.currentOrganizationSnapshot()};
      if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))throw new AppError(400,'HRIS_ORG_SNAPSHOT_INVALID','Snapshot organisasi harus berupa objek JSON');
      const [row]=await repository.saveOrganizationSnapshot({id:idGenerator(),name:input.versionName, snapshot:JSON.stringify(snapshot),summary:input.changeSummary,actorId}); await audit(actorId,'create','organization_snapshot',row.id,null,row); return row; },
    async currentOrganizationSnapshot() { return repository.currentOrganizationSnapshot(); },
    async organizationSnapshots() { return repository.organizationSnapshots(); },
    async decideOrganizationSnapshot(id,decision,actorId) { if(!['approved','archived'].includes(decision))throw new AppError(400,'HRIS_ORG_DECISION_INVALID','Keputusan versi struktur tidak valid');
      const [row]=await repository.decideOrganizationSnapshot({id,decision,actorId});if(!row)throw new AppError(404,'HRIS_ORG_VERSION_NOT_FOUND','Versi tidak ditemukan atau pembuat tidak dapat menyetujui versinya sendiri');return row; },
    async markOrganizationSnapshotApplied(id,actorId) { const [row]=await repository.markOrganizationSnapshotApplied({id,actorId});if(!row)throw new AppError(409,'HRIS_ORG_VERSION_NOT_APPROVED','Versi harus disetujui oleh pengguna lain sebelum ditandai diterapkan');return row; },
    async candidateAssessments(candidateId) { return repository.candidateAssessments({candidateId}); },
    async createCandidateReference(input,actorId) { const [row]=await repository.createCandidateReference({id:idGenerator(),candidateId:input.candidateId,referenceName:input.referenceName,relationship:input.relationship,contactNote:input.contactNote||null,actorId,notes:input.notes||null,result:input.result||'pending'});return row; },
    async candidateReferences(candidateId) { return repository.candidateReferences({candidateId}); },
    async internalCandidates(openingId) { return repository.internalCandidates({openingId}); },
    async expressInternalInterest(openingId,statement,userId) { const employeeId=await employeeForUser(userId);const [opening]=await repository.findOpenJobOpening({openingId});if(!opening)throw new AppError(404,'HRIS_OPENING_NOT_FOUND','Lowongan aktif tidak ditemukan');
      const [row]=await repository.insertInternalInterest({id:idGenerator(),employeeId,openingId,statement:statement||null});return row; },
    async listInternalInterests(openingId) { return repository.listInternalInterests({openingId:openingId||null}); },
    async decideInternalInterest(id,status,actorId) { if(!['reviewing','shortlisted','declined'].includes(status))throw new AppError(400,'HRIS_INTEREST_STATUS_INVALID','Status minat internal tidak valid');const [row]=await repository.decideInternalInterest({id,status,actorId});if(!row)throw new AppError(404,'HRIS_INTEREST_NOT_FOUND','Minat internal tidak ditemukan atau tidak dapat diputuskan oleh pemohon');return row; },
    async createCandidateAssessment(input,actorId) { const score=input.totalScore==null?null:Number(input.totalScore); if(score!==null&&(score<0||score>100))throw new AppError(400,'HRIS_SCORE_INVALID','Skor harus antara 0 sampai 100');
      if(!input.rubric||typeof input.rubric!=='object'||Array.isArray(input.rubric))throw new AppError(400,'HRIS_RUBRIC_INVALID','Rubrik harus berupa objek JSON');
      const [row]=await repository.createCandidateAssessment({id:idGenerator(),candidateId:input.candidateId,stage:input.stage,interviewerId:input.interviewerEmployeeId||null,
          rubric:JSON.stringify(input.rubric||{}),score,recommendation:input.recommendation||'pending',notes:input.privateNotes||null,actorId});return row; },
    async recruitmentAnalytics() { const [stages,sources,closures,cycle]=await Promise.all([
      repository.candidateStages(),
      repository.candidateSources(),
      repository.candidateClosureReasons(),
      repository.timeToHire()
    ]);return {stages,sources,closureReasons:closures,timeToHire:cycle[0]}; },
    async saveOfferTemplate(input,actorId) { const [row]=await repository.saveOfferTemplate({id:idGenerator(),code:input.code,name:input.name,body:input.body,fields:JSON.stringify(input.fields||[]),actorId});return row; },
    async listOfferTemplates() { return repository.listOfferTemplates(); },
    async listOffers(status) {
      if (status && !OFFER_STATUSES.includes(status)) throw new AppError(400,'HRIS_OFFER_STATUS_INVALID','Status penawaran tidak valid');
      return repository.listOffers({ status: status || null });
    },
    async listCalibrations(cycleId) { return repository.listCalibrations({ cycleId: cycleId || null }); },
    async createOffer(input,actorId) { const [row]=await repository.createOffer({id:idGenerator(),candidateId:input.candidateId,templateId:input.templateId||null,data:JSON.stringify(input.offerData||{}),actorId});return row; },
    async decideOffer(id,decision,actorId,note) { if(!['approved','declined','withdrawn'].includes(decision))throw new AppError(400,'HRIS_OFFER_DECISION_INVALID','Keputusan penawaran tidak valid');
      const [row]=await repository.decideOffer({id,decision,actorId,note:note||null});
      if(!row)throw new AppError(404,'HRIS_OFFER_NOT_FOUND','Penawaran tidak ditemukan atau tidak dapat disetujui oleh pemohon');return row; },
    async listPerformanceCycles() { return repository.listPerformanceCycles(); },
    async savePerformanceCycle(input,actorId) { const [row]=await repository.savePerformanceCycle({id:idGenerator(),code:input.code,name:input.name,startsOn:input.startsOn,endsOn:input.endsOn,configuration:JSON.stringify(input.configuration||{}),actorId});return row; },
    async setPerformanceCycleStatus(id,status,actorId) { if(!['open','calibration','closed'].includes(status))throw new AppError(400,'HRIS_CYCLE_STATUS_INVALID','Status siklus tidak valid');
      const [row]=await repository.setPerformanceCycleStatus({id,status,actorId});if(!row)throw new AppError(404,'HRIS_CYCLE_NOT_FOUND','Siklus tidak ditemukan atau pembuat tidak dapat menyetujui pembukaannya');return row; },
    async savePerformanceGoal(input,actorId) { const [row]=await repository.savePerformanceGoal({id:idGenerator(),cycleId:input.cycleId||null,employeeId:input.employeeId,parentGoalId:input.parentGoalId||null,title:input.title,description:input.description||null,measure:input.measure||null,target:input.targetValue??null,
        weight:Number(input.weight||1),actorId,dueDate:input.dueDate||null});return row; },
    async updatePerformanceGoal(id,input,actorId) { if(input.status&&!['draft','submitted','approved','completed','cancelled'].includes(input.status))throw new AppError(400,'HRIS_GOAL_STATUS_INVALID','Status target kinerja tidak valid');const [row]=await repository.updatePerformanceGoal({id,actualValue:input.actualValue??null,status:input.status||null,action:input.status||'progress_update',actorId}); if(!row)throw new AppError(404,'HRIS_GOAL_NOT_FOUND','Target kinerja tidak ditemukan');return row; },
    async listPerformanceGoals(employeeId) { return repository.listPerformanceGoals({employeeId:employeeId||null}); },
    async calibratePerformance(input,actorId) { const [row]=await repository.calibratePerformance({id:idGenerator(),...input,actorId});return row; },
    async createSurvey(input,actorId) { if(!Array.isArray(input.questions))throw new AppError(400,'HRIS_SURVEY_QUESTIONS_INVALID','Daftar pertanyaan harus berupa array');const [row]=await repository.createSurvey({id:idGenerator(),code:input.code,title:input.title,questions:JSON.stringify(input.questions||[]),anonymous:input.anonymous!==false,recurrence:input.recurrence||'once',startsAt:input.startsAt||null,endsAt:input.endsAt||null,actorId});return row; },
    async listSurveys(openOnly=false) { return repository.listSurveys(openOnly); },
    async setSurveyStatus(id,status,actorId) { if(!['open','closed','archived'].includes(status))throw new AppError(400,'HRIS_SURVEY_STATUS_INVALID','Status survei tidak valid');
      const [row]=await repository.setSurveyStatus({id,status});if(!row)throw new AppError(404,'HRIS_SURVEY_NOT_FOUND','Survei tidak ditemukan');await audit(actorId,'status_change','survey',id,null,row);return row; },
    async submitSurveyResponse(surveyId,answers,userId) { if(!answers||typeof answers!=='object'||Array.isArray(answers))throw new AppError(400,'HRIS_SURVEY_ANSWERS_INVALID','Jawaban survei harus berupa objek JSON');const [survey]=await repository.findOpenSurvey({surveyId});if(!survey)throw new AppError(404,'HRIS_SURVEY_CLOSED','Survei tidak ditemukan atau belum/sudah ditutup');
      const employeeId=survey.anonymous?null:await employeeForUser(userId);const [row]=await repository.insertSurveyResponse({id:idGenerator(),surveyId,employeeId,answers:JSON.stringify(answers)});return row; },
    async surveySummary(surveyId) { return repository.surveySummary({surveyId}); },
    async serviceSlaDashboard() { return repository.serviceSlaDashboard(); },
    async reportSafetyIncident(input,actorId,selfService=false) { if(!['low','moderate','serious','critical'].includes(input.severity))throw new AppError(400,'HRIS_INCIDENT_SEVERITY_INVALID','Tingkat keparahan insiden tidak valid');const employeeId=selfService?await employeeForUser(actorId):(input.employeeId||null);const [row]=await repository.reportSafetyIncident({id:idGenerator(),employeeId,branchId:selfService?null:(input.branchId||null),occurredAt:input.occurredAt,incidentType:input.incidentType,severity:input.severity,description:input.description,actorId});
      await audit(actorId,'report','safety_incident',row.id,null,row);return row; },
    async safetyIncidents(status='all') { return repository.safetyIncidents(status); },
    async updateSafetyIncident(id,input,actorId) { const [row]=await repository.updateSafetyIncident({id,status:input.status||null,investigatorId:input.investigatorId||null,actions:input.correctiveActions?JSON.stringify(input.correctiveActions):null});
      if(!row)throw new AppError(404,'HRIS_INCIDENT_NOT_FOUND','Insiden tidak ditemukan');await audit(actorId,'investigation_update','safety_incident',id,null,row);return row; },
    async createHealthCheck(input,actorId) { const [row]=await repository.createHealthCheck({id:idGenerator(),employeeId:input.employeeId,checkType:input.checkType,dueOn:input.dueOn,restrictionNote:input.restrictionNote||null,actorId});return row; },
    async healthChecks(employeeId) { return repository.healthChecks({employeeId:employeeId||null}); },
    async updateHealthCheck(id,input) { const [row]=await repository.updateHealthCheck({id,status:input.status,completedOn:input.completedOn||null,restrictionNote:input.restrictionNote||null});if(!row)throw new AppError(404,'HRIS_HEALTH_CHECK_NOT_FOUND','Pemeriksaan kesehatan tidak ditemukan');return row; },
    async createCertification(input,actorId) { const [row]=await repository.createCertification({id:idGenerator(),...input,actorId});return row; },
    async certifications(employeeId) { return repository.certifications({employeeId:employeeId||null}); },
    async requestTrainingReimbursement(input,actorId,selfService=false) { if(!Number.isFinite(Number(input.amount))||Number(input.amount)<0||!input.courseName||!input.reason)throw new AppError(400,'HRIS_REIMBURSEMENT_INVALID','Nama pelatihan, alasan, dan jumlah biaya harus valid');const employeeId=selfService?await employeeForUser(actorId):input.employeeId;const [row]=await repository.requestTrainingReimbursement({id:idGenerator(),employeeId,courseName:input.courseName,examName:input.examName||null,amount:Number(input.amount),reason:input.reason,actorId});return row; },
    async listTrainingReimbursements(employeeId) { return repository.listTrainingReimbursements({employeeId:employeeId||null}); },
    async decideTrainingReimbursement(id,status,actorId) { if(!['approved','rejected','paid'].includes(status))throw new AppError(400,'HRIS_DECISION_INVALID','Status reimbursement tidak valid');const [row]=await repository.decideTrainingReimbursement({id,status,actorId});if(!row)throw new AppError(404,'HRIS_REIMBURSEMENT_NOT_FOUND','Permintaan tidak ditemukan, status tidak sesuai, atau tidak dapat diputuskan oleh pemohon');return row; },
    async createInternalFormTemplate(input,actorId) { const [row]=await repository.createInternalFormTemplate({id:idGenerator(),code:input.code,title:input.title,formSchema:JSON.stringify(input.formSchema||{}),steps:JSON.stringify(input.approvalSteps||[]),actorId});return row; },
    async internalFormTemplates() { return repository.internalFormTemplates(); },
    async issueEmployeeAsset(input,actorId) { const [row]=await repository.issueEmployeeAsset({id:idGenerator(),employeeId:input.employeeId,assetType:input.assetType,assetTag:input.assetTag,description:input.description||null,issuedOn:input.issuedOn||new Date().toISOString().slice(0,10),actorId});return row; },
    async employeeAssets(employeeId) { return repository.employeeAssets({employeeId:employeeId||null}); },
    async returnEmployeeAsset(id,input,actorId) { const [row]=await repository.returnEmployeeAsset({id,returnedOn:input.returnedOn||null,condition:input.condition||'good',actorId,notes:input.notes||null});if(!row)throw new AppError(404,'HRIS_ASSET_NOT_FOUND','Aset belum dipinjamkan atau sudah dikembalikan');return row; },
    async list(type, filters = {}, actorId, isAdmin = false) {
      if (type && !TYPES.has(type)) throw new AppError(400,'HRIS_RECORD_TYPE_INVALID','Jenis data HR tidak valid');
      const employeeId = isAdmin ? null : await employeeForUser(actorId);
      const result=await repository.list({ type:type||null, status:filters.status||null, branchId:filters.branchId||null,
          department:filters.department||null, employeeId, limit:Math.min(Number(filters.limit)||50,200), offset:Math.max((Number(filters.page||1)-1)*Math.min(Number(filters.limit)||50,200),0) });
      await audit(actorId,'read',type||'all_records',null,null,{count:result.length});
      return result;
    },
    async create(input, actorId, options = {}) {
      const type = input.recordType;
      if (!TYPES.has(type)) throw new AppError(400,'HRIS_RECORD_TYPE_INVALID','Jenis data HR tidak valid');
      let employeeId = input.employeeId || null;
      let subjectEmployeeId=input.subjectEmployeeId||null;
      let visibility = ['public','team','restricted','anonymous'].includes(input.visibility) ? input.visibility : 'restricted';
      let status=input.status||'active';
      if(!options.selfService && ['employment_status_change','recruitment_request','probation_review','sensitive_access_request'].includes(type)) status='pending';
      if (options.selfService) {
        const selfServiceTypes=new Set(['suggestion','whistle_report','internal_form','self_review','peer_feedback','profile_validation',
          'conflict_declaration','announcement_ack','evaluation_response','achievement','performance_goal','career_plan','availability_schedule','remote_work','temporary_location']);
        if(!selfServiceTypes.has(type)) throw new AppError(403,'HRIS_SELF_SERVICE_FORBIDDEN','Jenis proses ini hanya dapat dibuat oleh HR');
        employeeId = await employeeForUser(actorId); subjectEmployeeId=type==='peer_feedback'?(input.subjectEmployeeId||null):null;
        visibility=type==='whistle_report'?'anonymous':'restricted';
        if(type==='whistle_report') employeeId=null;
        status=['suggestion','whistle_report'].includes(type)?'open':'submitted';
      }
      if (JSON.stringify(input.payload||{}).length>50000) throw new AppError(413,'HRIS_PAYLOAD_TOO_LARGE','Detail HR melebihi batas ukuran');
      const [record] = await repository.create({ id:idGenerator(), type, employeeId, subjectEmployeeId, branchId:options.selfService?null:(input.branchId||null),
        department:options.selfService?null:(input.department||null), status,
        title:String(input.title||type).slice(0,200), payload:JSON.stringify(input.payload||{}), visibility,
        dueAt:input.dueAt||null, actorId:actorId||null });
      await audit(type==='whistle_report'&&options.selfService?null:actorId,'create',type,record.id,null,record);
      return record;
    },
    async decide(id, input, actorId) { return transactionManager.run(async (transaction) => {
      if (!DECISIONS.has(input.status)) throw new AppError(400,'HRIS_DECISION_INVALID','Status keputusan tidak valid');
      const [before] = await repository.lockGovernanceRecord({id}, transaction);
      if (!before) throw new AppError(404,'HRIS_RECORD_NOT_FOUND','Data HR tidak ditemukan');
      if(input.status==='approved' && before.record_type==='employment_status_change') {
        const change=before.payload||{}; const employeeId=before.subject_employee_id||before.employee_id;
        if(!employeeId) throw new AppError(400,'HRIS_EMPLOYEE_REQUIRED','Karyawan untuk perubahan status tidak ditemukan');
        const [previousEmployee]=await repository.findEmployeeStatus({employeeId}, transaction);
        if(!previousEmployee) throw new AppError(404,'HRIS_EMPLOYEE_NOT_FOUND','Karyawan tidak ditemukan');
        if(change.employmentType) {
          if(!['permanent','contract','part_time','intern'].includes(change.employmentType)) throw new AppError(400,'HRIS_EMPLOYMENT_TYPE_INVALID','Jenis kerja tidak valid');
          await repository.updateEmploymentType({employmentType:change.employmentType,employeeId}, transaction);
        }
        if(change.status) {
          if(!['active','inactive','terminated'].includes(change.status)) throw new AppError(400,'HRIS_EMPLOYMENT_STATUS_INVALID','Status kepegawaian tidak valid');
          await repository.updateEmployeeStatus({status:change.status,employeeId}, transaction);
        }
        await repository.insertEmployeeStatusHistory({id:idGenerator(),employeeId,effectiveDate:change.effectiveDate||null,oldValue:JSON.stringify(previousEmployee),newValue:JSON.stringify(change),reason:before.title||'Perubahan status kerja disetujui',actorId}, transaction);
      }
      const [record] = await repository.decideGovernanceRecord({id,status:input.status,actorId,note:input.note||null}, transaction);
      if(!record) throw new AppError(403,'HRIS_SELF_APPROVAL_FORBIDDEN','Pemohon tidak dapat menyetujui proses yang dia ajukan');
      await audit(actorId,'decision',record.record_type,id,before,record, transaction);
      return record;
    }); },
    async analytics() {
      const [completeness, expiring, onboarding, due, scheduleExceptions, repeatedLateness] = await Promise.all([
        repository.profileCompleteness(),
        repository.upcomingContractAndProbationEnds(),
        repository.overdueOnboardingTasks(),
        repository.recordsDueSoonByType(),
        repository.attendanceConformance(),
        repository.frequentLateness()
      ]);
      return { profileCompleteness:{total:completeness[0].total,incomplete:completeness[0].incomplete}, upcomingEmploymentDates:expiring,
        overdueOnboardingTasks:onboarding[0].total, dueWithin30Days:due, scheduleExceptions, repeatedLateness };
    },
    async auditLog(filters={},actorId) { await audit(actorId,'read_audit','hr_governance_audit',null,null,{recordType:filters.recordType||null}); return repository.auditLog({type:filters.recordType||null}); },
    async temporaryAccess(input, actorId) {
      if (!input.userId || !input.scope || !input.reason || !input.startsAt || !input.expiresAt || new Date(input.expiresAt)<=new Date(input.startsAt) || new Date(input.expiresAt)-new Date(input.startsAt)>30*24*60*60*1000) throw new AppError(400,'HRIS_ACCESS_GRANT_INVALID','Periksa cakupan, alasan, dan masa akses (maksimal 30 hari)');
      const [result]=await repository.temporaryAccess({id:idGenerator(),...input,actorId});
      await audit(actorId,'request_access','sensitive_access_request',result.id,null,result); return result;
    },
    async listTemporaryAccess() { await repository.expireTemporaryAccessGrants(); return repository.listTemporaryAccess(); },
    async decideTemporaryAccess(id,status,actorId) {
      if (!['approved','rejected','revoked'].includes(status)) throw new AppError(400,'HRIS_DECISION_INVALID','Keputusan akses tidak valid');
      const [row]=await repository.decideTemporaryAccess({id,status,actorId});
      if(!row) throw new AppError(404,'HRIS_ACCESS_GRANT_NOT_FOUND','Permintaan akses tidak ditemukan atau tidak dapat disetujui oleh pemohon');
      await audit(actorId,status,'sensitive_access_request',id,null,row); return row;
    }
  };
}

export const hrisGovernanceService = createHrisGovernanceService();
