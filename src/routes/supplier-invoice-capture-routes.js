import { Router } from 'express';
import { createSupplierInvoiceCapture, downloadSupplierInvoiceDocument, listSupplierInvoiceCaptures, listSupplierInvoiceMatchCandidates, matchSupplierInvoiceCapture, reviewSupplierInvoiceCapture } from '../controllers/supplier-invoice-capture-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { uploadSupplierInvoice } from '../middleware/upload-supplier-invoice.js';

const router=Router();
router.use(authenticate,authorize('admin'));
router.get('/',listSupplierInvoiceCaptures);
router.get('/match-candidates',validateQuery(requestSchemas.supplierInvoiceMatchCandidates),listSupplierInvoiceMatchCandidates);
router.post('/',uploadSupplierInvoice,validate(requestSchemas.supplierInvoiceCaptureCreate),createSupplierInvoiceCapture);
router.get('/:id/document',validateUuidParam,downloadSupplierInvoiceDocument);
router.post('/:id/match',validateUuidParam,validate(requestSchemas.supplierInvoiceThreeWayMatch),matchSupplierInvoiceCapture);
router.patch('/:id/review',validateUuidParam,validate(requestSchemas.supplierInvoiceCaptureReview),reviewSupplierInvoiceCapture);
export default router;
