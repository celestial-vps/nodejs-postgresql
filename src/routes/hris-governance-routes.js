import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { hrisAccessAudit } from '../middleware/hris-access-audit.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { createGovernanceRecord, createTemporaryAccess, decideGovernanceRecord, decideTemporaryAccess,
  getGovernanceAnalytics, getGovernanceAudit, listGovernanceRecords, listTemporaryAccess, getJobCatalog, postJobLevel,
  postJobFamily, postCompetency, putPositionCompetencies, postCompetencyAssessment, getCompetencyGaps, getWorkPatterns,
  postWorkPattern, postEmployeeWorkPattern, getEmployeeWorkPatterns, getWorkCalendar, postWorkCalendar, postAttendanceAdjustment, getAttendanceAdjustments,
  decideAttendanceAdjustment, getTeamLeaveBlocks, postTeamLeaveBlock, getCarryoverRules, putCarryoverRule,
  getOrganizationOverview, simulateOrganization, getOrganizationSnapshots, postOrganizationSnapshot,
  decideOrganizationSnapshot, applyOrganizationSnapshot,
  getCandidateAssessments, getCandidateReferences, postCandidateReference, postCandidateAssessment, getRecruitmentAnalytics, postOfferTemplate, getOfferTemplates, getRecruitmentOffers, getPerformanceCalibrations,
  getInternalCandidates, postInternalInterest, getInternalInterests, decideInternalInterest,
  postRecruitmentOffer, decideRecruitmentOffer, getPerformanceCycles, postPerformanceCycle,
  getPerformanceGoals, postPerformanceGoal, patchPerformanceGoal, postPerformanceCalibration, putPerformanceCycleStatus,
  postSurvey, postSurveyResponse, getSurveySummary, getServiceSlaDashboard, getSurveys, putSurveyStatus, getOpenSurveys,
  postSafetyIncident, getSafetyIncidents, patchSafetyIncident, getHealthChecks, postHealthCheck, putHealthCheck,
  getCertifications, postCertification, postTrainingReimbursement, getTrainingReimbursements,
  decideTrainingReimbursement, getInternalFormTemplates, postInternalFormTemplate,
  getEmployeeAssets, postEmployeeAsset, returnEmployeeAsset } from '../controllers/hris-governance-controller.js';

const router=Router();
router.use(authenticate);
router.use(hrisAccessAudit);
router.get('/records',listGovernanceRecords);
router.post('/records',createGovernanceRecord);
router.post('/attendance-adjustments',postAttendanceAdjustment);
router.post('/temporary-access',createTemporaryAccess);
router.post('/surveys/:id/responses',validateUuidParam,postSurveyResponse);
router.get('/surveys/open',getOpenSurveys);
router.post('/recruitment/openings/:openingId/internal-interest',validateUuidParam,postInternalInterest);
router.post('/safety/incidents',postSafetyIncident);
router.get('/internal-form-templates',getInternalFormTemplates);
router.post('/training-reimbursements',postTrainingReimbursement);
router.use(authorize('admin'));
router.get('/assets',getEmployeeAssets);
router.get('/organization/overview',getOrganizationOverview);
router.post('/organization/simulate',simulateOrganization);
router.get('/organization/snapshots',getOrganizationSnapshots);
router.post('/organization/snapshots',postOrganizationSnapshot);
router.post('/organization/snapshots/:id/decision',validateUuidParam,decideOrganizationSnapshot);
router.post('/organization/snapshots/:id/apply',validateUuidParam,applyOrganizationSnapshot);
router.get('/recruitment/analytics',getRecruitmentAnalytics);
router.get('/candidates/:id/assessments',validateUuidParam,getCandidateAssessments);
router.get('/candidates/:id/references',validateUuidParam,getCandidateReferences);
router.post('/candidate-references',validate(requestSchemas.hrisCandidateReference),postCandidateReference);
router.get('/recruitment/openings/:openingId/internal-candidates',validateUuidParam,getInternalCandidates);
router.get('/recruitment/internal-interests',getInternalInterests);
router.post('/recruitment/internal-interests/:id/decision',validateUuidParam,decideInternalInterest);
router.post('/candidate-assessments',postCandidateAssessment);
router.get('/recruitment/offer-templates',getOfferTemplates);
router.post('/recruitment/offer-templates',validate(requestSchemas.hrisOfferTemplate),postOfferTemplate);
router.get('/recruitment/offers',getRecruitmentOffers);
router.post('/recruitment/offers',validate(requestSchemas.hrisRecruitmentOffer),postRecruitmentOffer);
router.post('/recruitment/offers/:id/decision',validateUuidParam,validate(requestSchemas.hrisRecruitmentOfferDecision),decideRecruitmentOffer);
router.get('/performance/cycles',getPerformanceCycles);
router.post('/performance/cycles',postPerformanceCycle);
router.put('/performance/cycles/:id/status',validateUuidParam,putPerformanceCycleStatus);
router.get('/performance/goals',getPerformanceGoals);
router.post('/performance/goals',postPerformanceGoal);
router.patch('/performance/goals/:id',validateUuidParam,patchPerformanceGoal);
router.get('/performance/calibrations',getPerformanceCalibrations);
router.post('/performance/calibrations',validate(requestSchemas.hrisPerformanceCalibration),postPerformanceCalibration);
router.post('/surveys',postSurvey);
router.get('/surveys',getSurveys);
router.put('/surveys/:id/status',validateUuidParam,putSurveyStatus);
router.get('/surveys/:id/summary',validateUuidParam,getSurveySummary);
router.get('/service-sla',getServiceSlaDashboard);
router.get('/safety/incidents',getSafetyIncidents);
router.patch('/safety/incidents/:id',validateUuidParam,patchSafetyIncident);
router.get('/health-checks',getHealthChecks);
router.post('/health-checks',postHealthCheck);
router.put('/health-checks/:id',validateUuidParam,putHealthCheck);
router.get('/certifications',getCertifications);
router.post('/certifications',postCertification);
router.get('/training-reimbursements',getTrainingReimbursements);
router.post('/training-reimbursements/:id/decision',validateUuidParam,decideTrainingReimbursement);
router.post('/internal-form-templates',postInternalFormTemplate);
router.post('/assets',postEmployeeAsset);
router.post('/assets/:id/return',validateUuidParam,returnEmployeeAsset);
router.get('/job-catalog',getJobCatalog);
router.post('/job-levels',postJobLevel);
router.post('/job-families',postJobFamily);
router.post('/competencies',postCompetency);
router.put('/positions/:id/competencies',validateUuidParam,putPositionCompetencies);
router.post('/competency-assessments',postCompetencyAssessment);
router.get('/competency-gaps',getCompetencyGaps);
router.get('/work-patterns',getWorkPatterns);
router.post('/work-patterns',postWorkPattern);
router.post('/employee-work-patterns',postEmployeeWorkPattern);
router.get('/employees/:id/work-patterns',validateUuidParam,getEmployeeWorkPatterns);
router.get('/work-calendar',getWorkCalendar);
router.post('/work-calendar',postWorkCalendar);
router.get('/attendance-adjustments',getAttendanceAdjustments);
router.post('/attendance-adjustments/:id/decision',validateUuidParam,decideAttendanceAdjustment);
router.get('/team-leave-blocks',getTeamLeaveBlocks);
router.post('/team-leave-blocks',validate(requestSchemas.hrisTeamLeaveBlock),postTeamLeaveBlock);
router.get('/leave-carryover-rules',getCarryoverRules);
router.put('/leave-carryover-rules',validate(requestSchemas.hrisLeaveCarryoverRule),putCarryoverRule);
router.post('/records/:id/decision',validateUuidParam,decideGovernanceRecord);
router.get('/analytics',getGovernanceAnalytics);
router.get('/audit',getGovernanceAudit);
router.get('/temporary-access',listTemporaryAccess);
router.post('/temporary-access/:id/decision',validateUuidParam,decideTemporaryAccess);
export default router;
