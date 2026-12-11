import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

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

export function createHrisGovernanceService({ db = sequelize, idGenerator = randomUUID } = {}) {
  const rows = async (sql, replacements = {}) => (await db.query(sql, { replacements }))[0];
  const employeeForUser = async (userId) => {
    const [employee] = await rows("SELECT id FROM hr_employees WHERE user_id=:userId AND status='active'", { userId });
    if (!employee) throw new AppError(404, 'HRIS_EMPLOYEE_NOT_FOUND', 'Profil karyawan tidak ditemukan');
    return employee.id;
  };
  const audit = (actorId, action, type, id, beforeData, afterData) => rows(`INSERT INTO hr_governance_audit
    (id,actor_id,action,record_type,record_id,before_data,after_data) VALUES (:id,:actorId,:action,:type,:recordId,:beforeData::jsonb,:afterData::jsonb)`,
  { id:idGenerator(), actorId:actorId||null, action, type, recordId:id||null,
    beforeData:beforeData==null?null:JSON.stringify(beforeData), afterData:afterData==null?null:JSON.stringify(afterData) });
  return {
    async jobCatalog() {
      const [levels,families,competencies,positions]=await Promise.all([
        rows('SELECT * FROM hr_job_levels ORDER BY rank'), rows('SELECT * FROM hr_job_families ORDER BY name'),
        rows('SELECT * FROM hr_competencies ORDER BY category,name'),
        rows(`SELECT p.id,p.title,p.job_level_id,COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'requiredLevel',pc.required_level)) FILTER(WHERE c.id IS NOT NULL),'[]'::jsonb) competencies
          FROM hr_positions p LEFT JOIN hr_position_competencies pc ON pc.position_id=p.id LEFT JOIN hr_competencies c ON c.id=pc.competency_id GROUP BY p.id ORDER BY p.title`)
      ]); return {levels,families,competencies,positions};
    },
    async saveJobLevel(input) {
      const [row]=await rows(`INSERT INTO hr_job_levels(id,code,name,rank,description) VALUES(:id,:code,:name,:rank,:description)
        ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,rank=EXCLUDED.rank,description=EXCLUDED.description RETURNING *`,
      {id:idGenerator(),code:input.code,name:input.name,rank:Number(input.rank),description:input.description||null}); return row;
    },
    async saveJobFamily(input) {
      const [row]=await rows(`INSERT INTO hr_job_families(id,code,name,description) VALUES(:id,:code,:name,:description)
        ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description RETURNING *`,
      {id:idGenerator(),code:input.code,name:input.name,description:input.description||null}); return row;
    },
    async saveCompetency(input) {
      const [row]=await rows(`INSERT INTO hr_competencies(id,code,name,category,description) VALUES(:id,:code,:name,:category,:description)
        ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,category=EXCLUDED.category,description=EXCLUDED.description RETURNING *`,
      {id:idGenerator(),code:input.code,name:input.name,category:input.category||'general',description:input.description||null}); return row;
    },
    async setPositionCompetencies(positionId, competencies) {
      if(!Array.isArray(competencies)||competencies.length>100||competencies.some(item=>!item.competencyId||Number(item.requiredLevel)<1||Number(item.requiredLevel)>5))throw new AppError(400,'HRIS_COMPETENCY_MATRIX_INVALID','Matriks kompetensi harus berisi level 1 sampai 5');
      await rows('DELETE FROM hr_position_competencies WHERE position_id=:positionId',{positionId});
      for (const item of competencies) await rows(`INSERT INTO hr_position_competencies(position_id,competency_id,required_level)
        VALUES(:positionId,:competencyId,:level)`,{positionId,competencyId:item.competencyId,level:Number(item.requiredLevel)});
      return this.jobCatalog();
    },
    async assessCompetency(input, actorId) {
      const employeeId=input.employeeId || await employeeForUser(actorId);
      const [row]=await rows(`INSERT INTO hr_employee_competencies(id,employee_id,competency_id,assessed_level,assessed_by,evidence)
        VALUES(:id,:employeeId,:competencyId,:level,:actorId,:evidence) ON CONFLICT(employee_id,competency_id)
        DO UPDATE SET assessed_level=EXCLUDED.assessed_level,assessed_by=EXCLUDED.assessed_by,assessed_at=now(),evidence=EXCLUDED.evidence RETURNING *`,
      {id:idGenerator(),employeeId,competencyId:input.competencyId,level:Number(input.level),actorId,evidence:input.evidence||null});
      await audit(actorId,'assess','employee_competency',row.id,null,row); return row;
    },
    async competencyGaps() { return rows(`SELECT e.id employee_id,e.employee_code,e.full_name,p.title position_title,c.name competency,pc.required_level,ec.assessed_level,
      pc.required_level-COALESCE(ec.assessed_level,0) gap FROM hr_employees e JOIN LATERAL (SELECT ea.* FROM hr_employee_assignments ea WHERE ea.employee_id=e.id
      AND ea.effective_from<=current_date AND (ea.effective_to IS NULL OR ea.effective_to>=current_date) ORDER BY ea.effective_from DESC LIMIT 1) a ON true
      JOIN hr_positions p ON p.id=a.position_id JOIN hr_position_competencies pc ON pc.position_id=p.id JOIN hr_competencies c ON c.id=pc.competency_id
      LEFT JOIN hr_employee_competencies ec ON ec.employee_id=e.id AND ec.competency_id=c.id WHERE a.effective_from<=current_date AND (a.effective_to IS NULL OR a.effective_to>=current_date)
      AND e.status='active' AND COALESCE(ec.assessed_level,0)<pc.required_level ORDER BY gap DESC,e.full_name`); },
    async workCalendars(branchId, from, to) { return rows(`SELECT * FROM hr_work_calendars WHERE (:branchId IS NULL OR branch_id=:branchId) AND calendar_date BETWEEN :from AND :to ORDER BY calendar_date`,{branchId:branchId||null,from,to}); },
    async saveWorkCalendar(input) { if(!input.date||!input.name||!input.timezone)throw new AppError(400,'HRIS_CALENDAR_INVALID','Tanggal, nama, dan zona waktu wajib diisi');const [row]=await rows(`INSERT INTO hr_work_calendars(id,branch_id,calendar_date,name,is_working_day,timezone,start_time,end_time)
      VALUES(:id,:branchId,:date,:name,:working,:timezone,:startTime,:endTime) ON CONFLICT(branch_id,calendar_date) DO UPDATE SET name=EXCLUDED.name,is_working_day=EXCLUDED.is_working_day,
      timezone=EXCLUDED.timezone,start_time=EXCLUDED.start_time,end_time=EXCLUDED.end_time RETURNING *`,{id:idGenerator(),branchId:input.branchId||null,date:input.date,name:input.name,working:Boolean(input.isWorkingDay),timezone:input.timezone||'Asia/Jakarta',startTime:input.startTime||null,endTime:input.endTime||null});return row; },
    async saveWorkPattern(input, actorId) { const [row]=await rows(`INSERT INTO hr_work_patterns(id,code,name,rules,department,job_title,created_by) VALUES(:id,:code,:name,:rules::jsonb,:department,:jobTitle,:actorId)
      ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,rules=EXCLUDED.rules,department=EXCLUDED.department,job_title=EXCLUDED.job_title,active=true RETURNING *`,{id:idGenerator(),code:input.code,name:input.name,rules:JSON.stringify(input.rules||{}),department:input.department||null,jobTitle:input.jobTitle||null,actorId});return row; },
    async listWorkPatterns() { return rows('SELECT * FROM hr_work_patterns WHERE active=true ORDER BY name'); },
    async assignWorkPattern(input,actorId) { const [row]=await rows(`INSERT INTO hr_employee_work_patterns(id,employee_id,work_pattern_id,effective_from,effective_to,created_by)
      VALUES(:id,:employeeId,:patternId,:from,:to,:actorId) RETURNING *`,{id:idGenerator(),employeeId:input.employeeId,patternId:input.workPatternId,from:input.effectiveFrom,to:input.effectiveTo||null,actorId});
      await audit(actorId,'assign','work_pattern',row.id,null,row);return row; },
    async employeeWorkPatterns(employeeId) { return rows(`SELECT ep.*,p.code,p.name,p.rules FROM hr_employee_work_patterns ep JOIN hr_work_patterns p ON p.id=ep.work_pattern_id
      WHERE ep.employee_id=:employeeId ORDER BY ep.effective_from DESC`,{employeeId}); },
    async requestAttendanceAdjustment(input, actorId) { const employeeId=input.employeeId||await employeeForUser(actorId); const [row]=await rows(`INSERT INTO hr_attendance_adjustment_requests
      (id,employee_id,attendance_id,proposed_check_in,proposed_check_out,reason,requested_by) VALUES(:id,:employeeId,:attendanceId,:checkIn,:checkOut,:reason,:actorId) RETURNING *`,
      {id:idGenerator(),employeeId,attendanceId:input.attendanceId||null,checkIn:input.checkIn||null,checkOut:input.checkOut||null,reason:input.reason,actorId});return row; },
    async attendanceAdjustments(status='pending') { return rows(`SELECT a.*,e.employee_code,e.full_name FROM hr_attendance_adjustment_requests a JOIN hr_employees e ON e.id=a.employee_id WHERE (:status='all' OR a.status=:status) ORDER BY a.created_at DESC`,{status}); },
    async decideAttendanceAdjustment(id,decision,actorId,note) { if(!['approved','rejected'].includes(decision)) throw new AppError(400,'HRIS_DECISION_INVALID','Keputusan tidak valid');
      const [row]=await rows(`UPDATE hr_attendance_adjustment_requests SET status=:decision,decided_by=:actorId,decision_note=:note,decided_at=now()
        WHERE id=:id AND requested_by IS DISTINCT FROM :actorId RETURNING *`,{id,decision,actorId,note:note||null}); if(!row) throw new AppError(404,'HRIS_ATTENDANCE_REQUEST_NOT_FOUND','Permintaan tidak ditemukan atau pemohon tidak dapat menyetujui permintaannya sendiri');
      if(decision==='approved'&&row.attendance_id) await rows(`UPDATE hr_attendance_records SET check_in_at=COALESCE(:checkIn,check_in_at),check_out_at=COALESCE(:checkOut,check_out_at),
        approved_by=:actorId,correction_note=:note,updated_at=now() WHERE id=:attendanceId AND employee_id=:employeeId`,{checkIn:row.proposed_check_in,checkOut:row.proposed_check_out,
          actorId,note:row.reason,attendanceId:row.attendance_id,employeeId:row.employee_id}); return row; },
    async createTeamLeaveBlock(input,actorId) { const [row]=await rows(`INSERT INTO hr_team_leave_blocks(id,branch_id,department,starts_on,ends_on,name,created_by)
      VALUES(:id,:branchId,:department,:startsOn,:endsOn,:name,:actorId) RETURNING *`,{id:idGenerator(),branchId:input.branchId||null,department:input.department||null,startsOn:input.startsOn,endsOn:input.endsOn,name:input.name,actorId}); return row; },
    async teamLeaveBlocks(from,to) { return rows('SELECT * FROM hr_team_leave_blocks WHERE starts_on<=:to AND ends_on>=:from ORDER BY starts_on',{from,to}); },
    async saveCarryoverRule(input) { const [row]=await rows(`INSERT INTO hr_leave_carryover_rules(id,leave_policy_id,max_days,expiry_months,active) VALUES(:id,:policyId,:maxDays,:expiryMonths,true)
      ON CONFLICT(leave_policy_id) DO UPDATE SET max_days=EXCLUDED.max_days,expiry_months=EXCLUDED.expiry_months,active=true RETURNING *`,{id:idGenerator(),policyId:input.leavePolicyId,maxDays:Number(input.maxDays),expiryMonths:Number(input.expiryMonths)});return row; },
    async carryoverRules() { return rows('SELECT r.*,p.name policy_name FROM hr_leave_carryover_rules r JOIN hr_leave_policies p ON p.id=r.leave_policy_id ORDER BY p.name'); },
    async organizationOverview() {
      const [leaders,depth,tenure,levels]=await Promise.all([
        rows(`SELECT e.id,e.employee_code,e.full_name,e.department,e.job_title,count(r.id)::int direct_reports
          FROM hr_employees e LEFT JOIN hr_employee_assignments a ON a.manager_employee_id=e.id AND a.effective_from<=current_date AND (a.effective_to IS NULL OR a.effective_to>=current_date)
          LEFT JOIN hr_employees r ON r.id=a.employee_id AND r.status='active' WHERE e.status='active' GROUP BY e.id HAVING count(r.id)>0 ORDER BY direct_reports DESC`),
        rows(`WITH RECURSIVE tree AS (
          SELECT e.id,e.id root_id,0 depth FROM hr_employees e WHERE e.status='active' AND NOT EXISTS(
            SELECT 1 FROM hr_employee_assignments a WHERE a.employee_id=e.id AND a.effective_from<=current_date AND (a.effective_to IS NULL OR a.effective_to>=current_date) AND a.manager_employee_id IS NOT NULL)
          UNION ALL SELECT child.id,tree.root_id,tree.depth+1 FROM tree JOIN hr_employee_assignments a ON a.manager_employee_id=tree.id
            AND a.effective_from<=current_date AND (a.effective_to IS NULL OR a.effective_to>=current_date) JOIN hr_employees child ON child.id=a.employee_id AND child.status='active' WHERE tree.depth<20)
          SELECT max(depth)::int max_layers,round(avg(depth)::numeric,2) avg_layers FROM tree`),
        rows(`SELECT department,job_title,count(*)::int headcount,round(avg(current_date-hire_date),1)::numeric avg_tenure_days
          FROM hr_employees WHERE status='active' GROUP BY department,job_title ORDER BY department,job_title`),
        rows(`SELECT job_level_id,count(*)::int positions FROM hr_positions WHERE active=true GROUP BY job_level_id ORDER BY job_level_id`)
      ]);
      return {managerSpan:leaders,organizationDepth:depth[0],roleTenure:tenure,positionLevels:levels};
    },
    async simulateOrganization(input) {
      const changes=Array.isArray(input.changes)?input.changes:[];
      if(changes.length>500) throw new AppError(400,'HRIS_SIMULATION_TOO_LARGE','Simulasi dibatasi maksimal 500 perubahan');
      const current=await rows(`SELECT e.id,e.employee_code,e.department,e.branch_id,a.manager_employee_id,a.org_unit_id,a.position_id
        FROM hr_employees e LEFT JOIN LATERAL (SELECT ea.* FROM hr_employee_assignments ea WHERE ea.employee_id=e.id AND ea.effective_from<=current_date
          AND (ea.effective_to IS NULL OR ea.effective_to>=current_date) ORDER BY ea.effective_from DESC LIMIT 1) a ON true WHERE e.status='active'`);
      const projected=current.map(item=>({...item}));
      for(const change of changes) { const person=projected.find(row=>row.id===change.employeeId); if(!person) throw new AppError(404,'HRIS_EMPLOYEE_NOT_FOUND','Karyawan simulasi tidak ditemukan');
        for(const key of ['manager_employee_id','department','branch_id','org_unit_id','position_id']) if(change[key]!==undefined) person[key]=change[key]; }
      const span=new Map(); for(const person of projected) if(person.manager_employee_id) span.set(person.manager_employee_id,(span.get(person.manager_employee_id)||0)+1);
      return {headcount:projected.length,changed:changes.length,projectedManagerSpans:[...span.entries()].map(([managerId,directReports])=>({managerId,directReports})).sort((a,b)=>b.directReports-a.directReports),
        affectedEmployees:projected.filter((row,index)=>JSON.stringify(row)!==JSON.stringify(current[index])).map(({id,employee_code,department,branch_id,manager_employee_id,org_unit_id,position_id})=>({id,employee_code,department,branch_id,manager_employee_id,org_unit_id,position_id}))};
    },
    async saveOrganizationSnapshot(input,actorId) { const snapshot=input.snapshot||{employees:await this.currentOrganizationSnapshot()};
      if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))throw new AppError(400,'HRIS_ORG_SNAPSHOT_INVALID','Snapshot organisasi harus berupa objek JSON');
      const [row]=await rows(`INSERT INTO hr_org_structure_versions(id,version_name,snapshot,change_summary,created_by) VALUES(:id,:name,:snapshot::jsonb,:summary,:actorId) RETURNING *`,
      {id:idGenerator(),name:input.versionName, snapshot:JSON.stringify(snapshot),summary:input.changeSummary,actorId}); await audit(actorId,'create','organization_snapshot',row.id,null,row); return row; },
    async currentOrganizationSnapshot() { return rows(`SELECT e.id,e.employee_code,e.full_name,e.department,e.job_title,e.branch_id,
      a.org_unit_id,a.position_id,a.manager_employee_id,a.matrix_manager_employee_id,a.effective_from FROM hr_employees e
      LEFT JOIN LATERAL (SELECT ea.* FROM hr_employee_assignments ea WHERE ea.employee_id=e.id AND ea.effective_from<=current_date AND (ea.effective_to IS NULL OR ea.effective_to>=current_date)
      ORDER BY ea.effective_from DESC LIMIT 1) a ON true WHERE e.status='active' ORDER BY e.department,e.full_name`); },
    async organizationSnapshots() { return rows('SELECT id,version_name,change_summary,status,created_by,approved_by,created_at,approved_at,applied_at FROM hr_org_structure_versions ORDER BY created_at DESC'); },
    async decideOrganizationSnapshot(id,decision,actorId) { if(!['approved','archived'].includes(decision))throw new AppError(400,'HRIS_ORG_DECISION_INVALID','Keputusan versi struktur tidak valid');
      const [row]=await rows(`UPDATE hr_org_structure_versions SET status=:decision,approved_by=:actorId,approved_at=CASE WHEN :decision='approved' THEN now() ELSE approved_at END
        WHERE id=:id AND created_by IS DISTINCT FROM :actorId AND status='draft' RETURNING *`,{id,decision,actorId});if(!row)throw new AppError(404,'HRIS_ORG_VERSION_NOT_FOUND','Versi tidak ditemukan atau pembuat tidak dapat menyetujui versinya sendiri');return row; },
    async markOrganizationSnapshotApplied(id,actorId) { const [row]=await rows(`UPDATE hr_org_structure_versions SET status='applied',applied_at=now() WHERE id=:id AND status='approved' AND approved_by IS DISTINCT FROM :actorId RETURNING *`,{id,actorId});if(!row)throw new AppError(409,'HRIS_ORG_VERSION_NOT_APPROVED','Versi harus disetujui oleh pengguna lain sebelum ditandai diterapkan');return row; },
    async candidateAssessments(candidateId) { return rows(`SELECT a.*,e.full_name interviewer_name FROM hr_candidate_assessments a LEFT JOIN hr_employees e ON e.id=a.interviewer_employee_id WHERE a.candidate_id=:candidateId ORDER BY a.created_at DESC`,{candidateId}); },
    async createCandidateReference(input,actorId) { const [row]=await rows(`INSERT INTO hr_candidate_references(id,candidate_id,reference_name,relationship,contact_note,checked_by,checked_at,notes)
      VALUES(:id,:candidateId,:referenceName,:relationship,:contactNote,:actorId,CASE WHEN :result='pending' THEN NULL ELSE now() END,:notes) RETURNING *`,
      {id:idGenerator(),candidateId:input.candidateId,referenceName:input.referenceName,relationship:input.relationship,contactNote:input.contactNote||null,actorId,notes:input.notes||null,result:input.result||'pending'});return row; },
    async candidateReferences(candidateId) { return rows(`SELECT * FROM hr_candidate_references WHERE candidate_id=:candidateId ORDER BY created_at DESC`,{candidateId}); },
    async internalCandidates(openingId) { return rows(`SELECT e.id,e.employee_code,e.full_name,e.department,p.title current_position,
      count(pc.competency_id)::int required_competencies,count(pc.competency_id) FILTER(WHERE COALESCE(ec.assessed_level,0)>=pc.required_level)::int matched_competencies,
      CASE WHEN count(pc.competency_id)=0 THEN 0 ELSE round(count(pc.competency_id) FILTER(WHERE COALESCE(ec.assessed_level,0)>=pc.required_level)::numeric/count(pc.competency_id)*100,1) END match_percent
      FROM hr_job_openings o LEFT JOIN hr_positions target ON lower(target.title)=lower(o.title)
      LEFT JOIN hr_position_competencies pc ON pc.position_id=target.id JOIN hr_employees e ON e.status='active' AND e.department=o.department
      LEFT JOIN hr_employee_assignments a ON a.employee_id=e.id AND a.effective_from<=current_date AND (a.effective_to IS NULL OR a.effective_to>=current_date)
      LEFT JOIN hr_positions p ON p.id=a.position_id LEFT JOIN hr_employee_competencies ec ON ec.employee_id=e.id AND ec.competency_id=pc.competency_id
      WHERE o.id=:openingId GROUP BY e.id,e.employee_code,e.full_name,e.department,p.title ORDER BY match_percent DESC,e.full_name`,{openingId}); },
    async expressInternalInterest(openingId,statement,userId) { const employeeId=await employeeForUser(userId);const [opening]=await rows("SELECT id FROM hr_job_openings WHERE id=:openingId AND status='open'",{openingId});if(!opening)throw new AppError(404,'HRIS_OPENING_NOT_FOUND','Lowongan aktif tidak ditemukan');
      const [row]=await rows(`INSERT INTO hr_internal_job_interests(id,employee_id,opening_id,statement) VALUES(:id,:employeeId,:openingId,:statement) RETURNING *`,{id:idGenerator(),employeeId,openingId,statement:statement||null});return row; },
    async listInternalInterests(openingId) { return rows(`SELECT i.*,e.employee_code,e.full_name,o.title opening_title FROM hr_internal_job_interests i JOIN hr_employees e ON e.id=i.employee_id JOIN hr_job_openings o ON o.id=i.opening_id WHERE (:openingId IS NULL OR i.opening_id=:openingId) ORDER BY i.created_at DESC`,{openingId:openingId||null}); },
    async decideInternalInterest(id,status,actorId) { if(!['reviewing','shortlisted','declined'].includes(status))throw new AppError(400,'HRIS_INTEREST_STATUS_INVALID','Status minat internal tidak valid');const [row]=await rows(`UPDATE hr_internal_job_interests i SET status=:status,reviewed_by=:actorId WHERE id=:id AND i.status IN ('submitted','reviewing','shortlisted') AND NOT EXISTS(SELECT 1 FROM hr_employees e WHERE e.user_id=:actorId AND e.id=i.employee_id) RETURNING i.*`,{id,status,actorId});if(!row)throw new AppError(404,'HRIS_INTEREST_NOT_FOUND','Minat internal tidak ditemukan atau tidak dapat diputuskan oleh pemohon');return row; },
    async createCandidateAssessment(input,actorId) { const score=input.totalScore==null?null:Number(input.totalScore); if(score!==null&&(score<0||score>100))throw new AppError(400,'HRIS_SCORE_INVALID','Skor harus antara 0 sampai 100');
      if(!input.rubric||typeof input.rubric!=='object'||Array.isArray(input.rubric))throw new AppError(400,'HRIS_RUBRIC_INVALID','Rubrik harus berupa objek JSON');
      const [row]=await rows(`INSERT INTO hr_candidate_assessments(id,candidate_id,stage,interviewer_employee_id,rubric,total_score,recommendation,private_notes,created_by)
        VALUES(:id,:candidateId,:stage,:interviewerId,:rubric::jsonb,:score,:recommendation,:notes,:actorId) RETURNING *`,{id:idGenerator(),candidateId:input.candidateId,stage:input.stage,interviewerId:input.interviewerEmployeeId||null,
          rubric:JSON.stringify(input.rubric||{}),score,recommendation:input.recommendation||'pending',notes:input.privateNotes||null,actorId});return row; },
    async recruitmentAnalytics() { const [stages,sources,closures,cycle]=await Promise.all([
      rows("SELECT stage,count(*)::int count FROM hr_candidates GROUP BY stage ORDER BY stage"),
      rows("SELECT COALESCE(source_detail,source,'unknown') source,count(*)::int candidates,count(*) FILTER(WHERE stage='hired')::int hired FROM hr_candidates GROUP BY 1 ORDER BY candidates DESC"),
      rows("SELECT closure_reason,count(*)::int count FROM hr_candidates WHERE stage='rejected' GROUP BY closure_reason ORDER BY count DESC"),
      rows(`SELECT round(avg(EXTRACT(EPOCH FROM (hired_at - applied_at)) / 86400.0)::numeric,1) avg_days_to_hire,
        count(*)::int hires FROM hr_candidates WHERE hired_at IS NOT NULL`)
    ]);return {stages,sources,closureReasons:closures,timeToHire:cycle[0]}; },
    async saveOfferTemplate(input,actorId) { const [row]=await rows(`INSERT INTO hr_recruitment_offer_templates(id,code,name,body,fields,created_by) VALUES(:id,:code,:name,:body,:fields::jsonb,:actorId)
      ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,body=EXCLUDED.body,fields=EXCLUDED.fields,active=true,updated_at=now() RETURNING *`,{id:idGenerator(),code:input.code,name:input.name,body:input.body,fields:JSON.stringify(input.fields||[]),actorId});return row; },
    async createOffer(input,actorId) { const [row]=await rows(`INSERT INTO hr_recruitment_offers(id,candidate_id,template_id,offer_data,status,requested_by)
      VALUES(:id,:candidateId,:templateId,:data::jsonb,'pending_approval',:actorId) RETURNING *`,{id:idGenerator(),candidateId:input.candidateId,templateId:input.templateId||null,data:JSON.stringify(input.offerData||{}),actorId});return row; },
    async decideOffer(id,decision,actorId,note) { if(!['approved','declined','withdrawn'].includes(decision))throw new AppError(400,'HRIS_OFFER_DECISION_INVALID','Keputusan penawaran tidak valid');
      const [row]=await rows(`UPDATE hr_recruitment_offers SET status=:decision,decided_by=:actorId,decision_note=:note,updated_at=now() WHERE id=:id AND status='pending_approval' AND requested_by IS DISTINCT FROM :actorId RETURNING *`,{id,decision,actorId,note:note||null});
      if(!row)throw new AppError(404,'HRIS_OFFER_NOT_FOUND','Penawaran tidak ditemukan atau tidak dapat disetujui oleh pemohon');return row; },
    async listPerformanceCycles() { return rows('SELECT * FROM hr_performance_cycles ORDER BY starts_on DESC'); },
    async savePerformanceCycle(input,actorId) { const [row]=await rows(`INSERT INTO hr_performance_cycles(id,code,name,starts_on,ends_on,configuration,status,created_by)
      VALUES(:id,:code,:name,:startsOn,:endsOn,:configuration::jsonb,'draft',:actorId) ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on,configuration=EXCLUDED.configuration RETURNING *`,
      {id:idGenerator(),code:input.code,name:input.name,startsOn:input.startsOn,endsOn:input.endsOn,configuration:JSON.stringify(input.configuration||{}),actorId});return row; },
    async setPerformanceCycleStatus(id,status,actorId) { if(!['open','calibration','closed'].includes(status))throw new AppError(400,'HRIS_CYCLE_STATUS_INVALID','Status siklus tidak valid');
      const [row]=await rows("UPDATE hr_performance_cycles SET status=:status WHERE id=:id AND created_by IS DISTINCT FROM :actorId RETURNING *",{id,status,actorId});if(!row)throw new AppError(404,'HRIS_CYCLE_NOT_FOUND','Siklus tidak ditemukan atau pembuat tidak dapat menyetujui pembukaannya');return row; },
    async savePerformanceGoal(input,actorId) { const [row]=await rows(`INSERT INTO hr_performance_goals(id,cycle_id,employee_id,parent_goal_id,title,description,measure,target_value,weight,status,history,created_by,due_date)
      VALUES(:id,:cycleId,:employeeId,:parentGoalId,:title,:description,:measure,:target,:weight,'draft',jsonb_build_array(jsonb_build_object('action','created','at',now())),:actorId,:dueDate) RETURNING *`,
      {id:idGenerator(),cycleId:input.cycleId||null,employeeId:input.employeeId,parentGoalId:input.parentGoalId||null,title:input.title,description:input.description||null,measure:input.measure||null,target:input.targetValue??null,
        weight:Number(input.weight||1),actorId,dueDate:input.dueDate||null});return row; },
    async updatePerformanceGoal(id,input,actorId) { if(input.status&&!['draft','submitted','approved','completed','cancelled'].includes(input.status))throw new AppError(400,'HRIS_GOAL_STATUS_INVALID','Status target kinerja tidak valid');const [row]=await rows(`UPDATE hr_performance_goals SET actual_value=COALESCE(:actualValue,actual_value),status=COALESCE(:status,status),
      history=history||jsonb_build_array(jsonb_build_object('action',:action,'value',:actualValue,'by',:actorId,'at',now())),updated_at=now() WHERE id=:id RETURNING *`,
      {id,actualValue:input.actualValue??null,status:input.status||null,action:input.status||'progress_update',actorId}); if(!row)throw new AppError(404,'HRIS_GOAL_NOT_FOUND','Target kinerja tidak ditemukan');return row; },
    async listPerformanceGoals(employeeId) { return rows(`SELECT g.*,e.full_name employee_name,c.name cycle_name FROM hr_performance_goals g JOIN hr_employees e ON e.id=g.employee_id LEFT JOIN hr_performance_cycles c ON c.id=g.cycle_id WHERE (:employeeId IS NULL OR g.employee_id=:employeeId) ORDER BY g.due_date NULLS LAST`,{employeeId:employeeId||null}); },
    async calibratePerformance(input,actorId) { const [row]=await rows(`INSERT INTO hr_performance_calibrations(id,cycle_id,department,employee_id,original_score,calibrated_score,reason,calibrated_by)
      VALUES(:id,:cycleId,:department,:employeeId,:originalScore,:calibratedScore,:reason,:actorId) RETURNING *`,{id:idGenerator(),...input,actorId});return row; },
    async createSurvey(input,actorId) { if(!Array.isArray(input.questions))throw new AppError(400,'HRIS_SURVEY_QUESTIONS_INVALID','Daftar pertanyaan harus berupa array');const [row]=await rows(`INSERT INTO hr_survey_definitions(id,code,title,questions,anonymous,recurrence,starts_at,ends_at,status,created_by)
      VALUES(:id,:code,:title,:questions::jsonb,:anonymous,:recurrence,:startsAt,:endsAt,'draft',:actorId) RETURNING *`,{id:idGenerator(),code:input.code,title:input.title,questions:JSON.stringify(input.questions||[]),anonymous:input.anonymous!==false,recurrence:input.recurrence||'once',startsAt:input.startsAt||null,endsAt:input.endsAt||null,actorId});return row; },
    async listSurveys(openOnly=false) {
      const visibilityFilter = openOnly
        ? "WHERE status='open' AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now())"
        : '';
      return rows(`SELECT id,code,title,questions,anonymous,recurrence,starts_at,ends_at,status,created_at
        FROM hr_survey_definitions ${visibilityFilter} ORDER BY created_at DESC`);
    },
    async setSurveyStatus(id,status,actorId) { if(!['open','closed','archived'].includes(status))throw new AppError(400,'HRIS_SURVEY_STATUS_INVALID','Status survei tidak valid');
      const [row]=await rows('UPDATE hr_survey_definitions SET status=:status WHERE id=:id RETURNING id,code,title,status,starts_at,ends_at',{id,status});if(!row)throw new AppError(404,'HRIS_SURVEY_NOT_FOUND','Survei tidak ditemukan');await audit(actorId,'status_change','survey',id,null,row);return row; },
    async submitSurveyResponse(surveyId,answers,userId) { if(!answers||typeof answers!=='object'||Array.isArray(answers))throw new AppError(400,'HRIS_SURVEY_ANSWERS_INVALID','Jawaban survei harus berupa objek JSON');const [survey]=await rows("SELECT * FROM hr_survey_definitions WHERE id=:surveyId AND status='open' AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>now())",{surveyId});if(!survey)throw new AppError(404,'HRIS_SURVEY_CLOSED','Survei tidak ditemukan atau belum/sudah ditutup');
      const employeeId=survey.anonymous?null:await employeeForUser(userId);const [row]=await rows('INSERT INTO hr_survey_responses(id,survey_id,employee_id,answers) VALUES(:id,:surveyId,:employeeId,:answers::jsonb) RETURNING id,survey_id,submitted_at',{id:idGenerator(),surveyId,employeeId,answers:JSON.stringify(answers)});return row; },
    async surveySummary(surveyId) { return rows(`SELECT s.id,s.code,s.title,s.anonymous,s.status,count(r.id)::int response_count FROM hr_survey_definitions s LEFT JOIN hr_survey_responses r ON r.survey_id=s.id WHERE s.id=:surveyId GROUP BY s.id`,{surveyId}); },
    async serviceSlaDashboard() { return rows(`SELECT id,category,subject,priority,status,due_at,first_response_at,assigned_to,created_at,
      CASE WHEN status IN ('resolved','closed') THEN false ELSE due_at<now() END breached,
      CASE WHEN first_response_at IS NULL AND created_at+sla_hours*interval '1 hour'<now() THEN true ELSE false END response_breached
      FROM hr_service_requests ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 ELSE 3 END,due_at NULLS LAST`); },
    async reportSafetyIncident(input,actorId,selfService=false) { if(!['low','moderate','serious','critical'].includes(input.severity))throw new AppError(400,'HRIS_INCIDENT_SEVERITY_INVALID','Tingkat keparahan insiden tidak valid');const employeeId=selfService?await employeeForUser(actorId):(input.employeeId||null);const [row]=await rows(`INSERT INTO hr_safety_incidents(id,employee_id,branch_id,occurred_at,incident_type,severity,description,reported_by)
      VALUES(:id,:employeeId,:branchId,:occurredAt,:incidentType,:severity,:description,:actorId) RETURNING *`,{id:idGenerator(),employeeId,branchId:selfService?null:(input.branchId||null),occurredAt:input.occurredAt,incidentType:input.incidentType,severity:input.severity,description:input.description,actorId});
      await audit(actorId,'report','safety_incident',row.id,null,row);return row; },
    async safetyIncidents(status='all') {
      const statusFilter = status === 'all' ? '' : 'WHERE i.status=:status';
      return rows(`SELECT i.*,e.employee_code,e.full_name FROM hr_safety_incidents i
        LEFT JOIN hr_employees e ON e.id=i.employee_id ${statusFilter} ORDER BY i.occurred_at DESC`,
      status === 'all' ? {} : { status });
    },
    async updateSafetyIncident(id,input,actorId) { const [row]=await rows(`UPDATE hr_safety_incidents SET status=COALESCE(:status,status),investigator_id=COALESCE(:investigatorId,investigator_id),
      corrective_actions=COALESCE(:actions::jsonb,corrective_actions) WHERE id=:id RETURNING *`,{id,status:input.status||null,investigatorId:input.investigatorId||null,actions:input.correctiveActions?JSON.stringify(input.correctiveActions):null});
      if(!row)throw new AppError(404,'HRIS_INCIDENT_NOT_FOUND','Insiden tidak ditemukan');await audit(actorId,'investigation_update','safety_incident',id,null,row);return row; },
    async createHealthCheck(input,actorId) { const [row]=await rows(`INSERT INTO hr_employee_health_checks(id,employee_id,check_type,due_on,restriction_note,reviewed_by)
      VALUES(:id,:employeeId,:checkType,:dueOn,:restrictionNote,:actorId) RETURNING *`,{id:idGenerator(),employeeId:input.employeeId,checkType:input.checkType,dueOn:input.dueOn,restrictionNote:input.restrictionNote||null,actorId});return row; },
    async healthChecks(employeeId) { return rows(`SELECT h.*,e.employee_code,e.full_name FROM hr_employee_health_checks h JOIN hr_employees e ON e.id=h.employee_id WHERE (:employeeId IS NULL OR h.employee_id=:employeeId) ORDER BY h.due_on`,{employeeId:employeeId||null}); },
    async updateHealthCheck(id,input) { const [row]=await rows(`UPDATE hr_employee_health_checks SET status=:status,completed_on=:completedOn,restriction_note=:restrictionNote WHERE id=:id RETURNING *`,
      {id,status:input.status,completedOn:input.completedOn||null,restrictionNote:input.restrictionNote||null});if(!row)throw new AppError(404,'HRIS_HEALTH_CHECK_NOT_FOUND','Pemeriksaan kesehatan tidak ditemukan');return row; },
    async createCertification(input,actorId) { const [row]=await rows(`INSERT INTO hr_employee_certifications(id,employee_id,name,issuing_body,certificate_number,issued_on,expires_on,document_id,created_by)
      VALUES(:id,:employeeId,:name,:issuingBody,:certificateNumber,:issuedOn,:expiresOn,:documentId,:actorId) RETURNING *`,{id:idGenerator(),...input,actorId});return row; },
    async certifications(employeeId) { return rows(`SELECT c.*,e.employee_code,e.full_name FROM hr_employee_certifications c JOIN hr_employees e ON e.id=c.employee_id WHERE (:employeeId IS NULL OR c.employee_id=:employeeId) ORDER BY c.expires_on NULLS LAST`,{employeeId:employeeId||null}); },
    async requestTrainingReimbursement(input,actorId,selfService=false) { if(!Number.isFinite(Number(input.amount))||Number(input.amount)<0||!input.courseName||!input.reason)throw new AppError(400,'HRIS_REIMBURSEMENT_INVALID','Nama pelatihan, alasan, dan jumlah biaya harus valid');const employeeId=selfService?await employeeForUser(actorId):input.employeeId;const [row]=await rows(`INSERT INTO hr_training_reimbursements(id,employee_id,course_name,exam_name,amount,reason,created_by)
      VALUES(:id,:employeeId,:courseName,:examName,:amount,:reason,:actorId) RETURNING *`,{id:idGenerator(),employeeId,courseName:input.courseName,examName:input.examName||null,amount:Number(input.amount),reason:input.reason,actorId});return row; },
    async listTrainingReimbursements(employeeId) { return rows(`SELECT r.*,e.employee_code,e.full_name FROM hr_training_reimbursements r JOIN hr_employees e ON e.id=r.employee_id WHERE (:employeeId IS NULL OR r.employee_id=:employeeId) ORDER BY r.created_at DESC`,{employeeId:employeeId||null}); },
    async decideTrainingReimbursement(id,status,actorId) { if(!['approved','rejected','paid'].includes(status))throw new AppError(400,'HRIS_DECISION_INVALID','Status reimbursement tidak valid');const [row]=await rows(`UPDATE hr_training_reimbursements SET status=:status,decided_by=:actorId,paid_at=CASE WHEN :status='paid' THEN now() ELSE paid_at END WHERE id=:id AND created_by IS DISTINCT FROM :actorId AND ((:status='paid' AND status='approved') OR (:status<>'paid' AND status='pending')) RETURNING *`,{id,status,actorId});if(!row)throw new AppError(404,'HRIS_REIMBURSEMENT_NOT_FOUND','Permintaan tidak ditemukan, status tidak sesuai, atau tidak dapat diputuskan oleh pemohon');return row; },
    async createInternalFormTemplate(input,actorId) { const [row]=await rows(`INSERT INTO hr_internal_form_templates(id,code,title,form_schema,approval_steps,version,created_by)
      VALUES(:id,:code,:title,:formSchema::jsonb,:steps::jsonb,1,:actorId) ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,form_schema=EXCLUDED.form_schema,approval_steps=EXCLUDED.approval_steps,version=hr_internal_form_templates.version+1,updated_at=now() RETURNING *`,
      {id:idGenerator(),code:input.code,title:input.title,formSchema:JSON.stringify(input.formSchema||{}),steps:JSON.stringify(input.approvalSteps||[]),actorId});return row; },
    async internalFormTemplates() { return rows('SELECT * FROM hr_internal_form_templates WHERE active=true ORDER BY title'); },
    async issueEmployeeAsset(input,actorId) { const [row]=await rows(`INSERT INTO hr_employee_assets(id,employee_id,asset_type,asset_tag,description,issued_on,issued_by)
      VALUES(:id,:employeeId,:assetType,:assetTag,:description,:issuedOn,:actorId) RETURNING *`,{id:idGenerator(),employeeId:input.employeeId,assetType:input.assetType,assetTag:input.assetTag,description:input.description||null,issuedOn:input.issuedOn||new Date().toISOString().slice(0,10),actorId});return row; },
    async employeeAssets(employeeId) { return rows(`SELECT a.*,e.employee_code,e.full_name FROM hr_employee_assets a JOIN hr_employees e ON e.id=a.employee_id WHERE (:employeeId IS NULL OR a.employee_id=:employeeId) ORDER BY a.returned_on NULLS FIRST,a.issued_on DESC`,{employeeId:employeeId||null}); },
    async returnEmployeeAsset(id,input,actorId) { const [row]=await rows(`UPDATE hr_employee_assets SET returned_on=COALESCE(:returnedOn,current_date),condition_on_return=:condition,returned_to=:actorId,notes=COALESCE(:notes,notes) WHERE id=:id AND returned_on IS NULL RETURNING *`,
      {id,returnedOn:input.returnedOn||null,condition:input.condition||'good',actorId,notes:input.notes||null});if(!row)throw new AppError(404,'HRIS_ASSET_NOT_FOUND','Aset belum dipinjamkan atau sudah dikembalikan');return row; },
    async list(type, filters = {}, actorId, isAdmin = false) {
      if (type && !TYPES.has(type)) throw new AppError(400,'HRIS_RECORD_TYPE_INVALID','Jenis data HR tidak valid');
      const employeeId = isAdmin ? null : await employeeForUser(actorId);
      const result=await rows(`SELECT r.*, e.employee_code AS employee_code, e.full_name AS employee_name
        FROM hr_governance_records r LEFT JOIN hr_employees e ON e.id=r.employee_id
        WHERE (:type IS NULL OR r.record_type=:type) AND (:status IS NULL OR r.status=:status)
          AND (:branchId IS NULL OR r.branch_id=:branchId) AND (:department IS NULL OR r.department=:department)
          AND (:employeeId IS NULL OR r.employee_id=:employeeId OR r.subject_employee_id=:employeeId OR r.visibility='public')
        ORDER BY r.created_at DESC LIMIT :limit OFFSET :offset`, { type:type||null, status:filters.status||null, branchId:filters.branchId||null,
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
      const [record] = await rows(`INSERT INTO hr_governance_records
        (id,record_type,employee_id,subject_employee_id,branch_id,department,status,title,payload,visibility,due_at,created_by)
        VALUES (:id,:type,:employeeId,:subjectEmployeeId,:branchId,:department,:status,:title,:payload::jsonb,:visibility,:dueAt,:actorId) RETURNING *`,
      { id:idGenerator(), type, employeeId, subjectEmployeeId, branchId:options.selfService?null:(input.branchId||null),
        department:options.selfService?null:(input.department||null), status,
        title:String(input.title||type).slice(0,200), payload:JSON.stringify(input.payload||{}), visibility,
        dueAt:input.dueAt||null, actorId:actorId||null });
      await audit(type==='whistle_report'&&options.selfService?null:actorId,'create',type,record.id,null,record);
      return record;
    },
    async decide(id, input, actorId) {
      if (!DECISIONS.has(input.status)) throw new AppError(400,'HRIS_DECISION_INVALID','Status keputusan tidak valid');
      const [before] = await rows('SELECT * FROM hr_governance_records WHERE id=:id FOR UPDATE',{id});
      if (!before) throw new AppError(404,'HRIS_RECORD_NOT_FOUND','Data HR tidak ditemukan');
      if(input.status==='approved' && before.record_type==='employment_status_change') {
        const change=before.payload||{}; const employeeId=before.subject_employee_id||before.employee_id;
        if(!employeeId) throw new AppError(400,'HRIS_EMPLOYEE_REQUIRED','Karyawan untuk perubahan status tidak ditemukan');
        const [previousEmployee]=await rows('SELECT status,employment_type FROM hr_employees WHERE id=:employeeId',{employeeId});
        if(!previousEmployee) throw new AppError(404,'HRIS_EMPLOYEE_NOT_FOUND','Karyawan tidak ditemukan');
        if(change.employmentType) {
          if(!['permanent','contract','part_time','intern'].includes(change.employmentType)) throw new AppError(400,'HRIS_EMPLOYMENT_TYPE_INVALID','Jenis kerja tidak valid');
          await rows('UPDATE hr_employees SET employment_type=:employmentType,updated_at=now() WHERE id=:employeeId',{employmentType:change.employmentType,employeeId});
        }
        if(change.status) {
          if(!['active','inactive','terminated'].includes(change.status)) throw new AppError(400,'HRIS_EMPLOYMENT_STATUS_INVALID','Status kepegawaian tidak valid');
          await rows('UPDATE hr_employees SET status=:status,updated_at=now() WHERE id=:employeeId',{status:change.status,employeeId});
        }
        await rows(`INSERT INTO hr_employee_history(id,employee_id,effective_date,change_type,old_value,new_value,reason,recorded_by)
          VALUES(:id,:employeeId,COALESCE(:effectiveDate::date,current_date),'status',:oldValue::jsonb,:newValue::jsonb,:reason,:actorId)`,
        {id:idGenerator(),employeeId,effectiveDate:change.effectiveDate||null,oldValue:JSON.stringify(previousEmployee),newValue:JSON.stringify(change),reason:before.title||'Perubahan status kerja disetujui',actorId});
      }
      const [record] = await rows(`UPDATE hr_governance_records SET status=:status, decided_by=:actorId,
        payload=CASE WHEN :note IS NULL THEN payload ELSE payload || jsonb_build_object('decisionNote',:note) END,updated_at=now()
        WHERE id=:id AND created_by IS DISTINCT FROM :actorId RETURNING *`,{id,status:input.status,actorId,note:input.note||null});
      if(!record) throw new AppError(403,'HRIS_SELF_APPROVAL_FORBIDDEN','Pemohon tidak dapat menyetujui proses yang dia ajukan');
      await audit(actorId,'decision',record.record_type,id,before,record);
      return record;
    },
    async analytics() {
      const [completeness, expiring, onboarding, due, scheduleExceptions, repeatedLateness] = await Promise.all([
        rows(`SELECT count(*)::int total, count(*) FILTER(WHERE email IS NULL OR phone IS NULL OR department IS NULL OR job_title IS NULL)::int incomplete
          FROM hr_employees WHERE status='active'`),
        rows(`SELECT id,employee_code,full_name,employment_end_date,probation_end_date FROM hr_employees WHERE status='active'
          AND ((employment_end_date BETWEEN current_date AND current_date+90) OR (probation_end_date BETWEEN current_date AND current_date+30)) ORDER BY employment_end_date NULLS LAST`),
        rows("SELECT count(*)::int total FROM hr_governance_records WHERE record_type='onboarding_task' AND status NOT IN ('completed','cancelled') AND due_at<current_date"),
        rows('SELECT record_type,count(*)::int count FROM hr_governance_records WHERE due_at BETWEEN current_date AND current_date+30 AND status NOT IN (\'completed\',\'closed\',\'cancelled\') GROUP BY record_type ORDER BY count DESC'),
        rows(`SELECT e.id,e.employee_code,e.full_name,sa.work_date,CASE WHEN ar.id IS NULL THEN 'missing_attendance'
          WHEN ar.status='absent' THEN 'absent' WHEN ar.status='late' THEN 'late'
          WHEN ar.check_out_at::time < st.end_time THEN 'early_departure' END exception
          FROM hr_shift_assignments sa JOIN hr_employees e ON e.id=sa.employee_id JOIN hr_shift_templates st ON st.id=sa.shift_id
          LEFT JOIN hr_attendance_records ar ON ar.employee_id=sa.employee_id AND ar.attendance_date=sa.work_date
          WHERE sa.work_date BETWEEN current_date-30 AND current_date AND (ar.id IS NULL OR ar.status IN ('absent','late') OR ar.check_out_at::time<st.end_time)
          ORDER BY sa.work_date DESC LIMIT 300`),
        rows(`SELECT e.employee_code,e.full_name,count(*)::int late_count FROM hr_attendance_records a JOIN hr_employees e ON e.id=a.employee_id
          WHERE a.status='late' AND a.attendance_date>=current_date-90 GROUP BY e.id,e.employee_code,e.full_name HAVING count(*)>=3 ORDER BY late_count DESC LIMIT 100`)
      ]);
      return { profileCompleteness:{total:completeness[0].total,incomplete:completeness[0].incomplete}, upcomingEmploymentDates:expiring,
        overdueOnboardingTasks:onboarding[0].total, dueWithin30Days:due, scheduleExceptions, repeatedLateness };
    },
    async auditLog(filters={},actorId) { await audit(actorId,'read_audit','hr_governance_audit',null,null,{recordType:filters.recordType||null}); return rows(`SELECT * FROM hr_governance_audit WHERE (:type IS NULL OR record_type=:type) ORDER BY created_at DESC LIMIT 200`,{type:filters.recordType||null}); },
    async temporaryAccess(input, actorId) {
      if (!input.userId || !input.scope || !input.reason || !input.startsAt || !input.expiresAt || new Date(input.expiresAt)<=new Date(input.startsAt) || new Date(input.expiresAt)-new Date(input.startsAt)>30*24*60*60*1000) throw new AppError(400,'HRIS_ACCESS_GRANT_INVALID','Periksa cakupan, alasan, dan masa akses (maksimal 30 hari)');
      const [result]=await rows(`INSERT INTO hr_temporary_access_grants(id,user_id,scope,starts_at,expires_at,reason,requested_by)
        VALUES(:id,:userId,:scope,:startsAt,:expiresAt,:reason,:actorId) RETURNING *`,{id:idGenerator(),...input,actorId});
      await audit(actorId,'request_access','sensitive_access_request',result.id,null,result); return result;
    },
    async listTemporaryAccess() { await rows("UPDATE hr_temporary_access_grants SET status='expired' WHERE status='approved' AND expires_at<=now()"); return rows('SELECT g.*,u.email FROM hr_temporary_access_grants g JOIN users u ON u.id=g.user_id ORDER BY g.created_at DESC'); },
    async decideTemporaryAccess(id,status,actorId) {
      if (!['approved','rejected','revoked'].includes(status)) throw new AppError(400,'HRIS_DECISION_INVALID','Keputusan akses tidak valid');
      const [row]=await rows(`UPDATE hr_temporary_access_grants SET status=:status,decided_by=:actorId WHERE id=:id AND requested_by IS DISTINCT FROM :actorId RETURNING *`,{id,status,actorId});
      if(!row) throw new AppError(404,'HRIS_ACCESS_GRANT_NOT_FOUND','Permintaan akses tidak ditemukan atau tidak dapat disetujui oleh pemohon');
      await audit(actorId,status,'sensitive_access_request',id,null,row); return row;
    }
  };
}

export const hrisGovernanceService = createHrisGovernanceService();
