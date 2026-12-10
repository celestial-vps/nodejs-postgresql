import { inventoryWorkflowService } from '../services/inventory-workflow-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listPurchaseOrders = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listPurchaseOrders(request.validatedQuery, request.branchIds)));
});

export const getPurchasePriceVariance = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.getPurchasePriceVariance(request.validatedQuery, request.branchIds)));
});

export const createPurchaseOrder = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.createPurchaseOrder(request.body, request.user.id, request.branchIds)));
});

export const orderPurchaseOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.orderPurchaseOrder(request.params.id, request.branchIds)));
});

export const cancelPurchaseOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.cancelPurchaseOrder(request.params.id, request.branchIds)));
});

export const receivePurchaseOrder = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.receivePurchaseOrder(
    request.params.id, request.body, request.user.id, request.branchIds
  )));
});

export const listQualityInspections = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listQualityInspections(request.validatedQuery, request.branchIds)));
});

export const decideQualityInspectionLine = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.decideQualityInspectionLine(
    request.params.id,
    request.body.status,
    request.body.decisionNote,
    request.user.id,
    request.branchIds
  )));
});

export const listSupplierReturns = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listSupplierReturns(request.validatedQuery, request.branchIds)));
});

export const createSupplierReturn = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.createSupplierReturn(request.body, request.user.id, request.branchIds)));
});

export const transitionSupplierReturn = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.transitionSupplierReturn(
    request.params.id, request.body.status, request.body.resolutionNote, request.branchIds
  )));
});

export const listCycleCountSchedules = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listCycleCountSchedules(request.validatedQuery, request.branchIds)));
});

export const createCycleCountSchedule = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.createCycleCountSchedule(
    request.body, request.user.id, request.branchIds
  )));
});

export const setCycleCountScheduleActive = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.setCycleCountScheduleActive(
    request.params.id, request.body.active, request.branchIds
  )));
});

export const generateCycleCountTask = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.generateCycleCountTask(request.params.id, request.branchIds)));
});

export const listCycleCountTasks = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listCycleCountTasks(request.validatedQuery, request.branchIds)));
});

export const startCycleCountTask = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.startCycleCountTask(request.params.id, request.branchIds)));
});

export const listRecallTargets = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listRecallTargets(request.validatedQuery, request.branchIds)));
});

export const setRecallHold = (action) => asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.setRecallHold(
    request.params.targetType, request.params.id, action, request.body.reason, request.user.id, request.branchIds
  )));
});

export const traceRecallLot = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.traceLot(request.params.id, request.branchIds)));
});

export const traceRecallSerial = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.traceSerial(request.params.id, request.branchIds)));
});

export const listEligibleFulfillmentSales = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.eligibleFulfillmentSales(request.validatedQuery, request.branchIds)));
});

export const listFulfillmentOrders = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.listFulfillmentOrders(request.validatedQuery, request.branchIds)));
});

export const createFulfillmentOrder = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.createFulfillmentOrder(
    request.body, request.user.id, request.branchIds
  )));
});

export const transitionFulfillmentOrder = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.transitionFulfillmentOrder(
    request.params.id, request.body, request.branchIds
  )));
});

export const createFulfillmentShipment = asyncHandler(async (request, response) => {
  response.status(201).json(successResponse(await inventoryWorkflowService.createFulfillmentShipment(
    request.params.id,
    request.body,
    request.user.id,
    request.branchIds
  )));
});

export const deliverFulfillmentShipment = asyncHandler(async (request, response) => {
  response.json(successResponse(await inventoryWorkflowService.deliverFulfillmentShipment(request.params.id, request.branchIds)));
});
