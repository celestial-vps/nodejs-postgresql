import { hrisService } from '../services/hris-service.js';
import { hrisDocumentStorage } from '../services/hris-document-storage.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { AppError } from '../utils/errors.js';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { hrisFinanceService } from '../services/hris-finance-service.js';
import { hrisFinancialOperationsService } from '../services/hris-financial-operations-service.js';

export const listEmployees = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listEmployees(request.validatedQuery)));
});

export const createEmployee = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createEmployee(request.body)));
});

export const updateEmployee = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.updateEmployee(request.params.id, request.body)));
});

export const listShifts = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listShifts()));
});

export const createShift = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createShift(request.body)));
});

export const assignShift = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.assignShift(request.body, request.user.id)));
});

export const listAttendance = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listAttendance(request.validatedQuery)));
});

export const listMyAttendance = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listMyAttendance(request.user.id, request.validatedQuery)));
});

export const checkIn = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.checkIn(request.user.id, request.body)));
});

export const checkOut = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.checkOut(request.user.id, request.body)));
});

export const adjustAttendance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.adjustAttendance(request.body, request.user.id)));
});

export const listLeavePolicies = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listLeavePolicies()));
});

export const listMyLeavePolicies = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listLeavePolicies(true)));
});

export const createLeavePolicy = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createLeavePolicy(request.body)));
});

export const listLeaveRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listLeaveRequests(
    request.validatedQuery,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const createLeaveRequest = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createLeaveRequest(request.body, request.user.id)));
});

export const decideLeaveRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.decideLeaveRequest(
    request.params.id,
    request.user.id,
    request.body.decision,
    request.body.decisionNote,
    request.body.paymentReference
  )));
});

export const listOvertimeRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listOvertimeRequests(
    request.validatedQuery,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const createOvertimeRequest = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createOvertimeRequest(request.body, request.user.id)));
});

export const decideOvertimeRequest = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.decideOvertimeRequest(
    request.params.id,
    request.user.id,
    request.body.decision,
    request.body.decisionNote
  )));
});

export const listPayrollRules = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listPayrollRules()));
});

export const createPayrollRules = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createPayrollRules(request.body, request.user.id)));
});

export const listPayrollRuns = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listPayrollRuns(request.validatedQuery)));
});

export const getPayrollRun = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getPayrollRun(request.params.id)));
});

export const createPayrollRun = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createPayrollRun(request.body, request.user.id)));
});

export const approvePayrollRun = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.approvePayrollRun(request.params.id, request.user.id)));
});

export const listMyPayslips = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listMyPayslips(request.user.id, request.validatedQuery)));
});

export const listKpiReviews = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listKpiReviews(
    request.validatedQuery,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const createKpiReview = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createKpiReview(request.body, request.user.id)));
});

export const approveKpiReview = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.approveKpiReview(request.params.id, request.user.id)));
});

export const listJobOpenings = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listJobOpenings(request.validatedQuery)));
});

export const createJobOpening = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createJobOpening(request.body, request.user.id)));
});

export const listCandidates = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listCandidates(request.validatedQuery)));
});

export const createCandidate = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createCandidate(request.body)));
});

export const updateCandidate = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.updateCandidate(request.params.id, request.body)));
});

export const listLifecycleTasks = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listLifecycleTasks(request.validatedQuery)));
});

export const createLifecycleTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createLifecycleTask(request.body, request.user.id)));
});

export const updateLifecycleTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.updateLifecycleTask(request.params.id, request.body)));
});

export const listEmployeeDocuments = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listEmployeeDocuments(request.validatedQuery)));
});

export const createEmployeeDocument = asyncHandler(async (request, response) => {
  if (!request.file) throw new AppError(400, 'HR_DOCUMENT_FILE_REQUIRED', 'Pilih file dokumen sebelum menyimpan');
  const file = await hrisDocumentStorage.persistUpload(request.file);
  try {
    const document = await hrisService.createEmployeeDocument({
      ...request.body,
      ...file
    }, request.user.id);
    response.status(201).json(successResponse(document));
  } catch (error) {
    await hrisDocumentStorage.remove(file.storageKey);
    throw error;
  }
});

export const downloadEmployeeDocument = asyncHandler(async (request, response, next) => {
  const document = await hrisService.getEmployeeDocumentFile(request.params.id);
  const filePath = hrisDocumentStorage.resolvePath(document.storageKey);
  try {
    await stat(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(404, 'HR_DOCUMENT_FILE_NOT_FOUND', 'File dokumen tidak ditemukan pada volume privat');
    }
    throw error;
  }
  const fileName = String(document.originalFileName ?? 'hr-document')
    .replace(/[\u0000-\u001f\u007f"\\]/g, '_')
    .replace(/[^\x20-\x7e]/g, '_')
    .slice(0, 255) || 'hr-document';
  response.set({
    'Cache-Control': 'private, no-store',
    'Content-Type': document.contentType ?? 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'X-Content-Type-Options': 'nosniff'
  });
  createReadStream(filePath)
    .on('error', next)
    .pipe(response);
});

export const archiveEmployeeDocument = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.archiveEmployeeDocument(request.params.id)));
});

export const listTrainingPrograms = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listTrainingPrograms(request.validatedQuery)));
});

export const createTrainingProgram = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createTrainingProgram(request.body, request.user.id)));
});

export const listTrainingEnrollments = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listTrainingEnrollments(request.validatedQuery)));
});

export const createTrainingEnrollment = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createTrainingEnrollment(request.body, request.user.id)));
});

export const updateTrainingEnrollment = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.updateTrainingEnrollment(request.params.id, request.body)));
});

export const getReports = asyncHandler(async (_request, response) => {
  response.json(successResponse(await hrisService.getReports()));
});

export const listApprovals = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listApprovals(request.user.id)));
});

export const listHrisAuditLogs = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listHrisAuditLogs(request.validatedQuery)));
});

export const getOrgStructure = asyncHandler(async (_request, response) => {
  response.json(successResponse(await hrisService.listOrgStructure()));
});

export const createOrgUnit = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createOrgUnit(request.body)));
});

export const createPosition = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createPosition(request.body)));
});

export const assignEmployeePosition = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.assignEmployeePosition(request.body, request.user.id)));
});

export const getLeaveBalances = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getLeaveBalances(request.validatedQuery)));
});

export const getMyLeaveBalances = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getLeaveBalances(request.validatedQuery, request.user.id)));
});

export const getLeaveCalendar = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getLeaveCalendar(request.validatedQuery)));
});

export const listExpenseClaims = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listExpenseClaims(
    request.validatedQuery,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const createExpenseClaim = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createExpenseClaim(request.body, request.user.id)));
});

export const decideExpenseClaim = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.decideExpenseClaim(
    request.params.id,
    request.user.id,
    request.body.decision,
    request.body.decisionNote
  )));
});

export const listKpiTemplates = asyncHandler(async (_request, response) => {
  response.json(successResponse(await hrisService.listKpiTemplates()));
});

export const createKpiTemplate = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createKpiTemplate(request.body, request.user.id)));
});

export const listDevelopmentPlans = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listDevelopmentPlans(
    request.validatedQuery,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const createDevelopmentPlan = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createDevelopmentPlan(request.body, request.user.id)));
});

export const updateDevelopmentPlan = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.updateDevelopmentPlan(
    request.params.id,
    request.body,
    request.path.startsWith('/me/') ? request.user.id : null
  )));
});

export const listPayrollComponents = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listPayrollComponents(request.validatedQuery)));
});

export const createPayrollComponent = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.createPayrollComponent(request.body, request.user.id)));
});

export const archivePayrollComponent = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.archivePayrollComponent(request.params.id)));
});

export const savePayoutAccount = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.savePayoutAccount(
    request.params.id,
    request.body,
    request.user.id
  )));
});
export const requestMyPayoutAccountChange = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisService.requestMyPayoutAccountChange(request.user.id, request.body)));
});
export const listPayoutAccountChanges = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.listPayoutAccountChanges(request.query.status ?? 'all')));
});
export const decidePayoutAccountChange = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.decidePayoutAccountChange(request.params.id, request.user.id, request.body.decision, request.body.decisionNote)));
});

export const exportPayrollBankCsv = asyncHandler(async (request, response) => {
  const csv = await hrisService.exportPayrollBankCsv(request.params.id);
  response.type('text/csv; charset=utf-8');
  response.setHeader('Content-Disposition', `attachment; filename="payroll-${request.params.id}.csv"`);
  response.send(`\uFEFF${csv}`);
});

export const getPayrollFinanceSettings = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.getSettings()));
});

export const savePayrollFinanceSettings = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.saveSettings(request.body, request.user.id)));
});

export const previewPayrollJournal = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.preview(request.params.id)));
});

export const listPayrollFinanceEntries = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.list(request.query.runId)));
});

export const postPayrollJournal = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.post(request.params.id, request.user.id)));
});

export const reversePayrollJournal = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.reverse(request.params.id, request.body.reason, request.user.id)));
});

export const reconcilePayrollBank = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinanceService.reconcile(
    request.params.id, request.body.statementTotal, request.body.reference, request.user.id
  )));
});
export const reconcilePayrollBankLines = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinanceService.reconcileBankLines(request.params.id, request.body.lines, request.user.id)));
});

export const updatePayrollPaymentStatus = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.setPayment(
    request.params.id, request.params.employeeId, request.body.status, request.body.reference, request.body.note, request.user.id
  )));
});

export const getPayrollFinanceAudit = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.getAudit(request.params.id)));
});
export const getPayrollJournalReconciliation = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.journalReconciliation(request.params.id)));
});
export const getPayrollClosePackage = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.closePackage(request.params.id)));
});
export const exportPayrollFinanceAuditCsv = asyncHandler(async (request, response) => {
  const rows = await hrisFinanceService.getAudit(request.params.id);
  const csvCell = (value) => {
    let text = String(value ?? '');
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = ['created_at,action,actor_id,reason,snapshot', ...rows.map((row) => [row.created_at,row.action,row.actor_id,row.reason,JSON.stringify(row.snapshot)].map(csvCell).join(','))];
  response.type('text/csv; charset=utf-8').setHeader('Content-Disposition', `attachment; filename="payroll-audit-${request.params.id}.csv"`);
  response.send(`\uFEFF${lines.join('\r\n')}`);
});

export const getPayrollPayments = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.getPayments(request.params.id)));
});

export const getPayrollBankReconciliations = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.listReconciliations(request.params.id)));
});

export const getPayrollPeriodComparison = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.comparePeriods(request.validatedQuery.from, request.validatedQuery.to)));
});

export const getWorkforceBudgetActuals = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.getBudgetActuals(request.validatedQuery.from, request.validatedQuery.to)));
});

export const listWorkforceBudgets = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.listBudgets(request.validatedQuery.from, request.validatedQuery.to)));
});

export const saveWorkforceBudget = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinanceService.saveBudget(request.body, request.user.id)));
});

export const approveWorkforceBudget = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.approveBudget(request.params.id, request.user.id)));
});

export const getPayrollCloseChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.getCloseChecklist(request.validatedQuery.month, request.user.id)));
});

export const updatePayrollCloseChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.updateCloseChecklist(request.params.month, request.body.tasks, request.user.id)));
});

export const lockPayrollCloseChecklist = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinanceService.lockCloseChecklist(request.params.month, request.user.id)));
});

export const requestCompensationChange = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.requestCompensationChange(request.body, request.user.id)));
});
export const listCompensationChanges = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listCompensationChanges(request.query.status ?? 'all')));
});
export const decideCompensationChange = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.decideCompensationChange(request.params.id, request.user.id, request.body.decision, request.body.decisionNote)));
});
export const getCompensationHistory = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.compensationHistory(request.params.id)));
});
export const simulateSalaryRaise = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.simulateRaise(request.body)));
});
export const getPayrollAnomalies = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.payrollAnomalies(request.params.id)));
});
export const getDuplicatePayoutAccounts = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.duplicatePayoutAccounts()));
});
export const listPayrollLiabilities = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listLiabilities(request.query.runId)));
});
export const forecastPayrollLiabilities = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.forecastLiabilities()));
});
export const settlePayrollLiability = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.setLiabilitySettlement(request.params.id, request.body.settledAmount, request.body.dueDate, request.body.reference)));
});
export const createPayrollCorrection = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createPayrollCorrection(request.params.id, request.body, request.user.id)));
});
export const listPayrollCorrections = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listPayrollCorrections(request.query.runId)));
});
export const decidePayrollCorrection = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.decidePayrollCorrection(request.params.id, request.user.id, request.body.decision, request.body.decisionNote)));
});
export const postPayrollCorrection = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.postPayrollCorrection(request.params.id, request.user.id)));
});
export const requestPayrollPeriodReopen = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.requestPeriodReopen(request.body.month, request.body.reason, request.user.id)));
});
export const listPayrollPeriodReopenRequests = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listPeriodReopenRequests()));
});
export const decidePayrollPeriodReopen = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.decidePeriodReopen(request.params.id, request.user.id, request.body.decision, request.body.decisionNote)));
});
export const getLaborCostAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.laborCostAnalytics(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getShiftCoverageAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.shiftCoverage(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getShiftBudgetWarnings = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.shiftBudgetWarnings(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getTurnoverAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.turnoverAnalytics(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getRecruitmentAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.recruitmentAnalytics(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getTrainingCostAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.trainingCostAnalytics(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getExpiringHrDocuments = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.expiringHrDocuments(request.validatedQuery.withinDays)));
});
export const getTrainingKpiImpact = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.trainingKpiImpact(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getOvertimePatterns = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.overtimePatterns(request.validatedQuery.from, request.validatedQuery.to)));
});
export const getPayrollCostForecast = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.forecastPayrollCost()));
});
export const getExpenseAnalytics = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.expenseAnalytics(request.validatedQuery.from, request.validatedQuery.to)));
});
export const setRecruitmentBudget = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.setRecruitmentBudget(request.params.id, request.body.approvedBudget, request.body.actualCost)));
});
export const setTrainingCost = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.setTrainingCost(request.params.id, request.body.budgetAmount, request.body.actualCost)));
});
export const listExpensePolicies = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listExpensePolicies()));
});
export const saveExpensePolicy = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.saveExpensePolicy(request.body, request.user.id)));
});
export const listExpenseApprovalTiers = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listExpenseApprovalTiers()));
});
export const saveExpenseApprovalTier = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.saveExpenseApprovalTier(request.body)));
});
export const createTravelAdvance = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createTravelAdvance(request.body, request.user.id)));
});
export const listTravelAdvances = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listTravelAdvances(request.query.status ?? 'all')));
});
export const decideTravelAdvance = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.decideTravelAdvance(request.params.id, request.user.id, request.body.decision)));
});
export const settleTravelAdvance = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.settleTravelAdvance(request.params.id, request.body.accountedAmount, request.body.returnedAmount, request.body.notes)));
});
export const createEmployeeLoan = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createEmployeeLoan(request.body, request.user.id)));
});
export const listEmployeeLoans = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listEmployeeLoans(request.query.status ?? 'all')));
});
export const decideEmployeeLoan = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.decideEmployeeLoan(request.params.id, request.user.id, request.body.decision)));
});
export const listBenefitPlans = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listBenefitPlans()));
});
export const createBenefitPlan = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createBenefitPlan(request.body, request.user.id)));
});
export const listEmployeeBenefits = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listEmployeeBenefits()));
});
export const enrollEmployeeBenefit = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.enrollEmployeeBenefit(request.body, request.user.id)));
});
export const createBenefitInvoice = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createBenefitInvoice(request.body, request.user.id)));
});
export const listBenefitInvoices = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listBenefitInvoices()));
});
export const markBenefitInvoicePaid = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.markBenefitInvoicePaid(request.params.id, request.body.reference)));
});
export const listTaxDocuments = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listTaxDocuments(request.query.employeeId)));
});
export const createTaxDocument = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.createTaxDocument(request.body, request.user.id)));
});
export const listTravelPolicies = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisFinancialOperationsService.listTravelPolicies()));
});
export const saveTravelPolicy = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await hrisFinancialOperationsService.saveTravelPolicy(request.body, request.user.id)));
});

export const getPayrollTaxReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getPayrollTaxReport(request.validatedQuery.year)));
});
