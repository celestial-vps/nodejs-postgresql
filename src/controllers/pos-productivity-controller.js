import { posProductivityService } from '../services/pos-productivity-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

const scope = (request) => request.branchIds;

export const listTargets = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listTargets({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const saveTargets = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.saveTargets({
    ...request.body,
    branchIds: scope(request)
  }, request.user.id)));
});

export const listCommissionRules = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listCommissionRules({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const createCommissionRule = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.createCommissionRule(
    request.body, request.user.id, scope(request)
  )));
});

export const calculateCommission = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.calculateCommission({
    ...request.body,
    branchIds: scope(request)
  }, request.user.id)));
});

export const listCommissionCredits = asyncHandler(async (request, response) => {
  const isAdmin = request.user.role === 'admin';
  response.json(successResponse(await posProductivityService.listCommissionCredits({
    ...request.validatedQuery,
    userId: isAdmin ? request.validatedQuery.userId : request.user.id,
    branchIds: scope(request)
  })));
});

export const createLogbookEntry = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.createLogbookEntry(
    request.body, request.user.id, scope(request)
  )));
});

export const listLogbook = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listLogbook({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const createReviewTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.createReviewTask(
    request.body, request.user.id, scope(request)
  )));
});

export const listReviewTasks = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listReviewTasks({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const decideReviewTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.decideReviewTask(
    request.params.id, request.body, request.user.id, scope(request)
  )));
});

export const createCoaching = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.createCoaching(
    request.body, request.user.id, scope(request)
  )));
});

export const listPrivateCoaching = asyncHandler(async (request, response) => {
  const query = request.validatedQuery;
  response.json(successResponse(await posProductivityService.listPrivateCoaching({
    actorId: request.user.id,
    role: request.user.role,
    cashierId: request.user.role === 'admin' ? query.cashierId : (query.cashierId || request.user.id),
    branchIds: scope(request),
    limit: query.limit
  })));
});

export const createProcedureTemplate = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.saveProcedureTemplate(
    request.body, request.user.id, scope(request)
  )));
});

export const updateProcedureTemplate = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.saveProcedureTemplate(
    request.body, request.user.id, scope(request), request.params.id
  )));
});

export const listProcedureTemplates = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listProcedureTemplates({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const sampleCheckoutAudits = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.sampleCheckoutAudits({
    ...request.body,
    branchIds: scope(request)
  }, request.user.id)));
});

export const listCheckoutAudits = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listCheckoutAudits({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const reviewCheckoutAudit = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.reviewCheckoutAudit(
    request.params.id, request.body, request.user.id, scope(request)
  )));
});

export const saveReviewSchedule = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.saveReviewSchedule(
    request.body, request.user.id, scope(request)
  )));
});

export const listReviewSchedules = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listReviewSchedules({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const listShiftChecklistTemplates = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listShiftChecklistTemplates({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const saveShiftChecklistTemplate = asyncHandler(async (request, response) => {
  const status = request.params.id ? 200 : 201;
  response.status(status).json(successResponse(await posProductivityService.saveShiftChecklistTemplate(
    request.body, request.user.id, scope(request), request.params.id
  )));
});

export const deactivateShiftChecklistTemplate = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.deactivateShiftChecklistTemplate(
    request.params.id, scope(request)
  )));
});

export const completeShiftChecklist = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.completeShiftChecklist({
    shiftId: request.params.id,
    ...request.body,
    branchIds: scope(request),
    actorId: request.user.id,
    canManage: request.user.role === 'admin'
  })));
});

export const getShiftChecklistCompliance = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.getShiftChecklistCompliance({
    ...request.validatedQuery,
    branchIds: scope(request)
  })));
});

export const saveTrainingGate = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.saveTrainingGate(
    request.body, request.user.id
  )));
});

export const listTrainingGates = asyncHandler(async (_request, response) => {
  response.json(successResponse(await posProductivityService.listTrainingGates()));
});

export const recordTrainingCompletion = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await posProductivityService.recordTrainingCompletion(
    request.body, request.user.id
  )));
});

export const listTrainingCompletions = asyncHandler(async (request, response) => {
  response.json(successResponse(await posProductivityService.listTrainingCompletions(request.validatedQuery)));
});

export const checkTrainingPermission = asyncHandler(async (request, response) => {
  if (request.user.role === 'admin') {
    response.json(successResponse({
      permissionKey: request.params.permissionKey,
      required: false,
      completed: true,
      trainingKey: null
    }));
    return;
  }
  response.json(successResponse(await posProductivityService.assertPermissionTrained(
    request.user.id, request.params.permissionKey
  )));
});
