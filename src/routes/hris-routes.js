import { Router } from 'express';
import {
  approveKpiReview,
  archiveEmployeeDocument,
  archivePayrollComponent,
  approvePayrollRun,
  assignShift,
  assignEmployeePosition,
  adjustAttendance,
  checkIn,
  checkOut,
  createDevelopmentPlan,
  createEmployee,
  createExpenseClaim,
  createKpiReview,
  createKpiTemplate,
  createOrgUnit,
  createPosition,
  createPayrollComponent,
  createCandidate,
  createEmployeeDocument,
  downloadEmployeeDocument,
  createJobOpening,
  createLifecycleTask,
  createLeavePolicy,
  createLeaveRequest,
  createOvertimeRequest,
  createPayrollRun,
  createPayrollRules,
  createShift,
  createTrainingEnrollment,
  createTrainingProgram,
  decideLeaveRequest,
  decideExpenseClaim,
  decideOvertimeRequest,
  exportPayrollBankCsv,
  getLeaveBalances,
  getLeaveCalendar,
  getMyLeaveBalances,
  getOrgStructure,
  getPayrollTaxReport,
  getPayrollRun,
  getReports,
  listApprovals,
  listAttendance,
  listCandidates,
  listEmployees,
  listEmployeeDocuments,
  listHrisAuditLogs,
  listDevelopmentPlans,
  listExpenseClaims,
  listKpiTemplates,
  listJobOpenings,
  listLifecycleTasks,
  listKpiReviews,
  listLeavePolicies,
  listLeaveRequests,
  listMyAttendance,
  listMyLeavePolicies,
  listMyPayslips,
  listOvertimeRequests,
  listPayrollRules,
  listPayrollRuns,
  listPayrollComponents,
  listShifts,
  listTrainingEnrollments,
  listTrainingPrograms,
  updateCandidate,
  updateLifecycleTask,
  updateTrainingEnrollment,
  updateDevelopmentPlan,
  savePayoutAccount,
  updateEmployee
} from '../controllers/hris-controller.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { hrisPeopleSchemas } from '../dto/hris-people-schemas.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { uploadHrisDocument } from '../middleware/upload-hr-document.js';

const router = Router();

router.use(authenticate);
router.get('/me/attendance', validateQuery(requestSchemas.hrisList), listMyAttendance);
router.post('/me/attendance/check-in', checkIn);
router.post('/me/attendance/check-out', checkOut);
router.get('/me/leave-policies', listMyLeavePolicies);
router.get('/me/leave-requests', validateQuery(requestSchemas.hrisList), listLeaveRequests);
router.post('/me/leave-requests', validate(requestSchemas.hrisLeaveRequestCreate), createLeaveRequest);
router.get('/me/overtime-requests', validateQuery(requestSchemas.hrisList), listOvertimeRequests);
router.post('/me/overtime-requests', validate(requestSchemas.hrisOvertimeRequestCreate), createOvertimeRequest);
router.get('/me/pay-slips', validateQuery(requestSchemas.hrisList), listMyPayslips);
router.get('/me/kpi-reviews', validateQuery(requestSchemas.hrisList), listKpiReviews);
router.get('/me/leave-balance', validateQuery(hrisPeopleSchemas.leaveBalanceQuery), getMyLeaveBalances);
router.get('/me/expense-claims', validateQuery(hrisPeopleSchemas.expenseClaimList), listExpenseClaims);
router.post('/me/expense-claims', validate(hrisPeopleSchemas.expenseClaimCreate), createExpenseClaim);
router.get('/me/development-plans', validateQuery(hrisPeopleSchemas.developmentPlanList), listDevelopmentPlans);
router.patch('/me/development-plans/:id', validateUuidParam, validate(hrisPeopleSchemas.developmentPlanUpdate), updateDevelopmentPlan);

router.use(authorize('admin'));
router.get('/employees', validateQuery(requestSchemas.hrisList), listEmployees);
router.post('/employees', validate(requestSchemas.hrisEmployeeCreate), createEmployee);
router.patch('/employees/:id', validateUuidParam, validate(requestSchemas.hrisEmployeeUpdate), updateEmployee);
router.get('/shifts', listShifts);
router.post('/shifts', validate(requestSchemas.hrisShiftCreate), createShift);
router.post('/shift-assignments', validate(requestSchemas.hrisShiftAssignment), assignShift);
router.get('/attendance', validateQuery(requestSchemas.hrisAttendanceList), listAttendance);
router.post('/attendance/adjustments', validate(requestSchemas.hrisAttendanceAdjustment), adjustAttendance);
router.get('/leave-policies', listLeavePolicies);
router.post('/leave-policies', validate(requestSchemas.hrisLeavePolicyCreate), createLeavePolicy);
router.get('/leave-requests', validateQuery(requestSchemas.hrisList), listLeaveRequests);
router.post('/leave-requests/:id/decision', validateUuidParam, validate(requestSchemas.hrisDecision), decideLeaveRequest);
router.get('/overtime-requests', validateQuery(requestSchemas.hrisList), listOvertimeRequests);
router.post('/overtime-requests/:id/decision', validateUuidParam, validate(requestSchemas.hrisDecision), decideOvertimeRequest);
router.get('/payroll/rules', listPayrollRules);
router.post('/payroll/rules', validate(requestSchemas.hrisPayrollRulesCreate), createPayrollRules);
router.get('/payroll/runs', validateQuery(requestSchemas.hrisList), listPayrollRuns);
router.post('/payroll/runs', validate(requestSchemas.hrisPayrollRunCreate), createPayrollRun);
router.get('/payroll/runs/:id', validateUuidParam, getPayrollRun);
router.post('/payroll/runs/:id/approve', validateUuidParam, approvePayrollRun);
router.get('/kpi-reviews', validateQuery(requestSchemas.hrisList), listKpiReviews);
router.post('/kpi-reviews', validate(requestSchemas.hrisKpiReviewCreate), createKpiReview);
router.post('/kpi-reviews/:id/approve', validateUuidParam, approveKpiReview);
router.get('/org-structure', getOrgStructure);
router.post('/org-units', validate(hrisPeopleSchemas.orgUnitCreate), createOrgUnit);
router.post('/positions', validate(hrisPeopleSchemas.positionCreate), createPosition);
router.post('/employee-assignments', validate(hrisPeopleSchemas.employeeAssignmentCreate), assignEmployeePosition);
router.get('/leave-balances', validateQuery(hrisPeopleSchemas.leaveBalanceQuery), getLeaveBalances);
router.get('/leave-calendar', validateQuery(hrisPeopleSchemas.leaveCalendarQuery), getLeaveCalendar);
router.get('/expense-claims', validateQuery(hrisPeopleSchemas.expenseClaimList), listExpenseClaims);
router.post('/expense-claims/:id/decision', validateUuidParam, validate(hrisPeopleSchemas.expenseClaimDecision), decideExpenseClaim);
router.get('/kpi-templates', listKpiTemplates);
router.post('/kpi-templates', validate(hrisPeopleSchemas.kpiTemplateCreate), createKpiTemplate);
router.get('/development-plans', validateQuery(hrisPeopleSchemas.developmentPlanList), listDevelopmentPlans);
router.post('/development-plans', validate(hrisPeopleSchemas.developmentPlanCreate), createDevelopmentPlan);
router.patch('/development-plans/:id', validateUuidParam, validate(hrisPeopleSchemas.developmentPlanUpdate), updateDevelopmentPlan);
router.get('/payroll/components', validateQuery(hrisPeopleSchemas.payrollComponentList), listPayrollComponents);
router.post('/payroll/components', validate(hrisPeopleSchemas.payrollComponentCreate), createPayrollComponent);
router.post('/payroll/components/:id/archive', validateUuidParam, archivePayrollComponent);
router.get('/payroll/tax-report', validateQuery(hrisPeopleSchemas.payrollTaxYear), getPayrollTaxReport);
router.post('/employees/:id/payout-account', validateUuidParam, validate(hrisPeopleSchemas.payoutAccount), savePayoutAccount);
router.get('/payroll/runs/:id/export-bank.csv', validateUuidParam, exportPayrollBankCsv);
router.get('/recruitment/openings', validateQuery(requestSchemas.hrisOpeningList), listJobOpenings);
router.post('/recruitment/openings', validate(requestSchemas.hrisJobOpeningCreate), createJobOpening);
router.get('/recruitment/candidates', validateQuery(requestSchemas.hrisCandidateList), listCandidates);
router.post('/recruitment/candidates', validate(requestSchemas.hrisCandidateCreate), createCandidate);
router.patch('/recruitment/candidates/:id', validateUuidParam, validate(requestSchemas.hrisCandidateUpdate), updateCandidate);
router.get('/lifecycle/tasks', validateQuery(requestSchemas.hrisLifecycleTaskList), listLifecycleTasks);
router.post('/lifecycle/tasks', validate(requestSchemas.hrisLifecycleTaskCreate), createLifecycleTask);
router.patch('/lifecycle/tasks/:id', validateUuidParam, validate(requestSchemas.hrisLifecycleTaskUpdate), updateLifecycleTask);
router.get('/documents', validateQuery(requestSchemas.hrisDocumentList), listEmployeeDocuments);
router.post('/documents', uploadHrisDocument, validate(requestSchemas.hrisDocumentCreate), createEmployeeDocument);
router.get('/documents/:id/file', validateUuidParam, downloadEmployeeDocument);
router.post('/documents/:id/archive', validateUuidParam, archiveEmployeeDocument);
router.get('/training/programs', validateQuery(requestSchemas.hrisTrainingList), listTrainingPrograms);
router.post('/training/programs', validate(requestSchemas.hrisTrainingProgramCreate), createTrainingProgram);
router.get('/training/enrollments', validateQuery(requestSchemas.hrisTrainingEnrollmentList), listTrainingEnrollments);
router.post('/training/enrollments', validate(requestSchemas.hrisTrainingEnrollmentCreate), createTrainingEnrollment);
router.patch('/training/enrollments/:id', validateUuidParam, validate(requestSchemas.hrisTrainingEnrollmentUpdate), updateTrainingEnrollment);
router.get('/reports', getReports);
router.get('/approvals', listApprovals);
router.get('/audit-logs', validateQuery(requestSchemas.hrisList), listHrisAuditLogs);

export default router;
