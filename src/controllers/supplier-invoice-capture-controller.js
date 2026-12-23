import { supplierInvoiceCaptureService } from '../services/supplier-invoice-capture-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

export const listSupplierInvoiceCaptures = asyncHandler(async (_request,response) => response.json(successResponse(await supplierInvoiceCaptureService.list())));
export const listSupplierInvoiceMatchCandidates = asyncHandler(async (request,response) => response.json(successResponse(await supplierInvoiceCaptureService.listMatchCandidates(request.query.supplierName ?? ''))));
export const matchSupplierInvoiceCapture = asyncHandler(async (request,response) => response.json(successResponse(await supplierInvoiceCaptureService.match(request.params.id,request.body.purchaseOrderId,request.user.id))));
export const createSupplierInvoiceCapture = asyncHandler(async (request,response) => response.status(201).json(successResponse(await supplierInvoiceCaptureService.create(request.body,request.file,request.user.id))));
export const reviewSupplierInvoiceCapture = asyncHandler(async (request,response) => response.json(successResponse(await supplierInvoiceCaptureService.review(request.params.id,request.body,request.user.id))));
export const downloadSupplierInvoiceDocument = asyncHandler(async (request,response) => {
  const file = await supplierInvoiceCaptureService.getDocument(request.params.id);
  const safeName = encodeURIComponent(String(file.documentName).replace(/[\r\n"\\]/g,''));
  response.set('Content-Type',file.documentMime).set('Content-Disposition',`attachment; filename*=UTF-8''${safeName}`).send(file.documentData);
});
