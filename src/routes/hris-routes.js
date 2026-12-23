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
  getPayrollFinanceSettings,
  savePayrollFinanceSettings,
  previewPayrollJournal,
  listPayrollFinanceEntries,
  postPayrollJournal,
  reversePayrollJournal,
  reconcilePayrollBank,
  reconcilePayrollBankLines,
  updatePayrollPaymentStatus,
  getPayrollFinanceAudit,
  getPayrollJournalReconciliation,
  getPayrollClosePackage,
  exportPayrollFinanceAuditCsv,
  getPayrollPayments,
  getPayrollBankReconciliations,
  getPayrollPeriodComparison,
  getWorkforceBudgetActuals,
  listWorkforceBudgets,
  saveWorkforceBudget,
  approveWorkforceBudget,
  getPayrollCloseChecklist,
  updatePayrollCloseChecklist,
  lockPayrollCloseChecklist,
  requestCompensationChange,
  listCompensationChanges,
  decideCompensationChange,
  getCompensationHistory,
  simulateSalaryRaise,
  getPayrollAnomalies,
  getDuplicatePayoutAccounts,
  listPayrollLiabilities,
  forecastPayrollLiabilities,
  settlePayrollLiability,
  createPayrollCorrection,
  listPayrollCorrections,
  decidePayrollCorrection,
  postPayrollCorrection,
  requestPayrollPeriodReopen,
  listPayrollPeriodReopenRequests,
  decidePayrollPeriodReopen,
  getLaborCostAnalytics,
  getShiftCoverageAnalytics,
  getShiftBudgetWarnings,
  getTurnoverAnalytics,
  getRecruitmentAnalytics,
  getTrainingCostAnalytics,
  getExpiringHrDocuments,
  getTrainingKpiImpact,
  getOvertimePatterns,
  getPayrollCostForecast,
  getExpenseAnalytics,
  setRecruitmentBudget,
  setTrainingCost,
  listExpensePolicies,
  saveExpensePolicy,
  listExpenseApprovalTiers,
  saveExpenseApprovalTier,
  createTravelAdvance,
  listTravelAdvances,
  decideTravelAdvance,
  settleTravelAdvance,
  createEmployeeLoan,
  listEmployeeLoans,
  decideEmployeeLoan,
  listBenefitPlans,
  createBenefitPlan,
  listEmployeeBenefits,
  enrollEmployeeBenefit,
  createBenefitInvoice,
  listBenefitInvoices,
  markBenefitInvoicePaid,
  listTaxDocuments,
  createTaxDocument,
  listTravelPolicies,
  saveTravelPolicy,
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
  requestMyPayoutAccountChange,
  listPayoutAccountChanges,
  decidePayoutAccountChange,
  updateEmployee
} from '../controllers/hris-controller.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { hrisPeopleSchemas } from '../dto/hris-people-schemas.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { uploadHrisDocument } from '../middleware/upload-hr-document.js';
import { hrisAccessAudit } from '../middleware/hris-access-audit.js';
import {
  decideProfileChangeRequest, getEmployeeContracts, getEmployeeDirectory, getEmployeeHistory,
  getEmployeeServiceRequests, getExpiringEmployeeContracts, getMyEmployeeContacts,
  getEmployeeCustomFields, getEmployeeRetentionPolicies, getEmployeeRecognitions,
  getMyPolicyAcknowledgements, getMyColleagues,
  getMyProfileChangeRequests, getProfileChangeRequests, patchEmployeeServiceRequest,
  postEmployeeContract, postEmployeeHistory, postEmployeeServiceRequest, postEmployeeCustomField,
  putEmployeeRetentionPolicy, postEmployeeRecognition, postMyPolicyAcknowledgement,
  postMyEmployeeContact, postMyProfileChangeRequest
} from '../controllers/hris-employee-experience-controller.js';

const router = Router();

router.use(authenticate);
router.use(hrisAccessAudit);
router.get('/me/attendance', validateQuery(requestSchemas.hrisList), listMyAttendance);
router.post('/me/attendance/check-in', validate(requestSchemas.hrisAttendanceGeolocation), checkIn);
router.post('/me/attendance/check-out', validate(requestSchemas.hrisAttendanceGeolocation), checkOut);
router.get('/me/leave-policies', listMyLeavePolicies);
router.get('/me/leave-requests', validateQuery(requestSchemas.hrisList), listLeaveRequests);
router.post('/me/leave-requests', validate(requestSchemas.hrisLeaveRequestCreate), createLeaveRequest);
router.get('/me/overtime-requests', validateQuery(requestSchemas.hrisList), listOvertimeRequests);
router.post('/me/overtime-requests', validate(requestSchemas.hrisOvertimeRequestCreate), createOvertimeRequest);
router.post('/me/payout-account-change-requests', validate(hrisPeopleSchemas.payoutAccountChange), requestMyPayoutAccountChange);
router.get('/me/pay-slips', validateQuery(requestSchemas.hrisList), listMyPayslips);
router.get('/me/kpi-reviews', validateQuery(requestSchemas.hrisList), listKpiReviews);
router.get('/me/leave-balance', validateQuery(hrisPeopleSchemas.leaveBalanceQuery), getMyLeaveBalances);
router.get('/me/expense-claims', validateQuery(hrisPeopleSchemas.expenseClaimList), listExpenseClaims);
router.post('/me/expense-claims', validate(hrisPeopleSchemas.expenseClaimCreate), createExpenseClaim);
router.get('/me/development-plans', validateQuery(hrisPeopleSchemas.developmentPlanList), listDevelopmentPlans);
router.patch('/me/development-plans/:id', validateUuidParam, validate(hrisPeopleSchemas.developmentPlanUpdate), updateDevelopmentPlan);
router.get('/me/profile-change-requests', getMyProfileChangeRequests);
router.post('/me/profile-change-requests', postMyProfileChangeRequest);
router.get('/me/contacts', getMyEmployeeContacts);
router.post('/me/contacts', postMyEmployeeContact);
router.get('/me/service-requests', getEmployeeServiceRequests);
router.post('/me/service-requests', postEmployeeServiceRequest);
router.get('/me/policy-acknowledgements', getMyPolicyAcknowledgements);
router.post('/me/policy-acknowledgements', postMyPolicyAcknowledgement);
router.post('/me/recognitions', postEmployeeRecognition);
router.get('/me/colleagues', getMyColleagues);

router.use(authorize('admin'));
router.get('/employee-experience/custom-fields', getEmployeeCustomFields);
router.post('/employee-experience/custom-fields', postEmployeeCustomField);
router.get('/employee-experience/document-retention', getEmployeeRetentionPolicies);
router.put('/employee-experience/document-retention', putEmployeeRetentionPolicy);
router.get('/employee-experience/recognitions', getEmployeeRecognitions);
router.get('/employee-experience/directory', getEmployeeDirectory);
router.get('/employee-experience/history/:employeeId', validateUuidParam, getEmployeeHistory);
router.post('/employee-experience/history', postEmployeeHistory);
router.get('/employee-experience/contracts', getEmployeeContracts);
router.get('/employee-experience/contracts/expiring', getExpiringEmployeeContracts);
router.post('/employee-experience/contracts', postEmployeeContract);
router.get('/employee-experience/profile-change-requests', getProfileChangeRequests);
router.post('/employee-experience/profile-change-requests/:id/decision', validateUuidParam, decideProfileChangeRequest);
router.get('/employee-experience/service-requests', getEmployeeServiceRequests);
router.patch('/employee-experience/service-requests/:id', validateUuidParam, patchEmployeeServiceRequest);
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
router.get('/payout-account-change-requests', listPayoutAccountChanges);
router.post('/payout-account-change-requests/:id/decision', validateUuidParam, validate(requestSchemas.hrisCompensationDecision), decidePayoutAccountChange);
router.get('/payroll/runs/:id/export-bank.csv', validateUuidParam, exportPayrollBankCsv);
router.get('/payroll/finance/settings', getPayrollFinanceSettings);
router.put('/payroll/finance/settings', validate(requestSchemas.hrisPayrollFinanceSettings), savePayrollFinanceSettings);
router.get('/payroll/finance/entries', listPayrollFinanceEntries);
router.get('/payroll/runs/:id/journal-preview', validateUuidParam, previewPayrollJournal);
router.post('/payroll/runs/:id/post-journal', validateUuidParam, postPayrollJournal);
router.post('/payroll/runs/:id/reverse-journal', validateUuidParam, validate(requestSchemas.hrisPayrollJournalReversal), reversePayrollJournal);
router.post('/payroll/runs/:id/bank-reconciliations', validateUuidParam, validate(requestSchemas.hrisPayrollBankReconciliation), reconcilePayrollBank);
router.post('/payroll/runs/:id/bank-reconciliations/lines', validateUuidParam, validate(requestSchemas.hrisPayrollBankReconciliationLines), reconcilePayrollBankLines);
router.put('/payroll/runs/:id/payments/:employeeId', validateUuidParam, validate(requestSchemas.hrisPayrollPaymentStatus), updatePayrollPaymentStatus);
router.get('/payroll/runs/:id/finance-audit', validateUuidParam, getPayrollFinanceAudit);
router.get('/payroll/runs/:id/journal-reconciliation', validateUuidParam, getPayrollJournalReconciliation);
router.get('/payroll/runs/:id/close-package', validateUuidParam, getPayrollClosePackage);
router.get('/payroll/runs/:id/finance-audit.csv', validateUuidParam, exportPayrollFinanceAuditCsv);
router.get('/payroll/runs/:id/anomalies', validateUuidParam, getPayrollAnomalies);
router.post('/payroll/runs/:id/corrections', validateUuidParam, validate(requestSchemas.hrisPayrollCorrection), createPayrollCorrection);
router.get('/payroll/corrections', listPayrollCorrections);
router.post('/payroll/corrections/:id/decision', validateUuidParam, validate(requestSchemas.hrisCompensationDecision), decidePayrollCorrection);
router.post('/payroll/corrections/:id/post', validateUuidParam, postPayrollCorrection);
router.get('/payroll/runs/:id/payments', validateUuidParam, getPayrollPayments);
router.get('/payroll/runs/:id/bank-reconciliations', validateUuidParam, getPayrollBankReconciliations);
router.get('/payroll/finance/period-comparison', validateQuery(requestSchemas.hrisFinanceRange), getPayrollPeriodComparison);
router.get('/payroll/close-checklist', validateQuery(requestSchemas.hrisPayrollCloseMonth), getPayrollCloseChecklist);
router.put('/payroll/close-checklist/:month', validate(requestSchemas.hrisPayrollCloseMonth, 'params'), validate(requestSchemas.hrisPayrollChecklistUpdate), updatePayrollCloseChecklist);
router.post('/payroll/close-checklist/:month/lock', validate(requestSchemas.hrisPayrollCloseMonth, 'params'), lockPayrollCloseChecklist);
router.get('/workforce/budgets', validateQuery(requestSchemas.hrisFinanceRange), listWorkforceBudgets);
router.post('/workforce/budgets', validate(requestSchemas.hrisWorkforceBudget), saveWorkforceBudget);
router.post('/workforce/budgets/:id/approve', validateUuidParam, approveWorkforceBudget);
router.get('/workforce/budget-actuals', validateQuery(requestSchemas.hrisFinanceRange), getWorkforceBudgetActuals);
router.post('/compensation-changes', validate(requestSchemas.hrisCompensationChange), requestCompensationChange);
router.get('/compensation-changes', validateQuery(requestSchemas.hrisList), listCompensationChanges);
router.post('/compensation-changes/:id/decision', validateUuidParam, validate(requestSchemas.hrisCompensationDecision), decideCompensationChange);
router.get('/employees/:id/compensation-history', validateUuidParam, getCompensationHistory);
router.post('/payroll/simulate-raise', validate(requestSchemas.hrisRaiseSimulation), simulateSalaryRaise);
router.get('/payroll/duplicate-payout-accounts', getDuplicatePayoutAccounts);
router.get('/payroll/liabilities', listPayrollLiabilities);
router.get('/payroll/liabilities/forecast', forecastPayrollLiabilities);
router.put('/payroll/liabilities/:id/settlement', validateUuidParam, validate(requestSchemas.hrisLiabilitySettle), settlePayrollLiability);
router.post('/payroll/period-reopen-requests', validate(requestSchemas.hrisPeriodReopen), requestPayrollPeriodReopen);
router.get('/payroll/period-reopen-requests', listPayrollPeriodReopenRequests);
router.post('/payroll/period-reopen-requests/:id/decision', validateUuidParam, validate(requestSchemas.hrisCompensationDecision), decidePayrollPeriodReopen);
router.get('/analytics/labor-cost', validateQuery(requestSchemas.hrisFinanceRange), getLaborCostAnalytics);
router.get('/analytics/shift-coverage', validateQuery(requestSchemas.hrisFinanceRange), getShiftCoverageAnalytics);
router.get('/analytics/shift-budget-warnings', validateQuery(requestSchemas.hrisFinanceRange), getShiftBudgetWarnings);
router.get('/analytics/turnover', validateQuery(requestSchemas.hrisFinanceRange), getTurnoverAnalytics);
router.get('/analytics/recruitment', validateQuery(requestSchemas.hrisFinanceRange), getRecruitmentAnalytics);
router.get('/analytics/training-cost', validateQuery(requestSchemas.hrisFinanceRange), getTrainingCostAnalytics);
router.get('/analytics/training-kpi-impact', validateQuery(requestSchemas.hrisFinanceRange), getTrainingKpiImpact);
router.get('/analytics/overtime-patterns', validateQuery(requestSchemas.hrisFinanceRange), getOvertimePatterns);
router.get('/payroll/cost-forecast', getPayrollCostForecast);
router.get('/analytics/expiring-documents', validateQuery(requestSchemas.hrisExpiryWindow), getExpiringHrDocuments);
router.get('/analytics/expenses', validateQuery(requestSchemas.hrisFinanceRange), getExpenseAnalytics);
router.put('/recruitment/openings/:id/budget', validateUuidParam, validate(requestSchemas.hrisRecruitmentBudget), setRecruitmentBudget);
router.put('/training/programs/:id/cost', validateUuidParam, validate(requestSchemas.hrisTrainingCost), setTrainingCost);
router.get('/expense-policies', listExpensePolicies);
router.post('/expense-policies', validate(requestSchemas.hrisExpensePolicy), saveExpensePolicy);
router.get('/expense-approval-tiers', listExpenseApprovalTiers);
router.post('/expense-approval-tiers', validate(requestSchemas.hrisExpenseApprovalTier), saveExpenseApprovalTier);
router.get('/travel-advances', listTravelAdvances);
router.post('/travel-advances', validate(requestSchemas.hrisTravelAdvance), createTravelAdvance);
router.post('/travel-advances/:id/decision', validateUuidParam, validate(requestSchemas.hrisTravelDecision), decideTravelAdvance);
router.post('/travel-advances/:id/settlement', validateUuidParam, validate(requestSchemas.hrisTravelSettlement), settleTravelAdvance);
router.get('/travel-policies', listTravelPolicies);
router.post('/travel-policies', validate(requestSchemas.hrisTravelPolicy), saveTravelPolicy);
router.get('/employee-loans', listEmployeeLoans);
router.post('/employee-loans', validate(requestSchemas.hrisEmployeeLoan), createEmployeeLoan);
router.post('/employee-loans/:id/decision', validateUuidParam, validate(requestSchemas.hrisCompensationDecision), decideEmployeeLoan);
router.get('/benefit-plans', listBenefitPlans);
router.post('/benefit-plans', validate(requestSchemas.hrisBenefitPlan), createBenefitPlan);
router.get('/employee-benefits', listEmployeeBenefits);
router.post('/employee-benefits', validate(requestSchemas.hrisEmployeeBenefit), enrollEmployeeBenefit);
router.get('/benefit-invoices', listBenefitInvoices);
router.post('/benefit-invoices', validate(requestSchemas.hrisBenefitInvoice), createBenefitInvoice);
router.post('/benefit-invoices/:id/paid', validateUuidParam, validate(requestSchemas.hrisMarkInvoicePaid), markBenefitInvoicePaid);
router.get('/tax-documents', listTaxDocuments);
router.post('/tax-documents', validate(requestSchemas.hrisTaxDocument), createTaxDocument);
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
