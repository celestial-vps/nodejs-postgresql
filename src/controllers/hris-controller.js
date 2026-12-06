import { hrisService } from '../services/hris-service.js';
import { hrisDocumentStorage } from '../services/hris-document-storage.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { AppError } from '../utils/errors.js';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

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
  response.status(201).json(successResponse(await hrisService.checkIn(request.user.id)));
});

export const checkOut = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.checkOut(request.user.id)));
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
    request.body.decisionNote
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

export const exportPayrollBankCsv = asyncHandler(async (request, response) => {
  const csv = await hrisService.exportPayrollBankCsv(request.params.id);
  response.type('text/csv; charset=utf-8');
  response.setHeader('Content-Disposition', `attachment; filename="payroll-${request.params.id}.csv"`);
  response.send(`\uFEFF${csv}`);
});

export const getPayrollTaxReport = asyncHandler(async (request, response) => {
  response.json(successResponse(await hrisService.getPayrollTaxReport(request.validatedQuery.year)));
});
