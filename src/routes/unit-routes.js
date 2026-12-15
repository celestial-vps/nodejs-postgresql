import { Router } from 'express';
import { unitService } from '../services/unit-service.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', asyncHandler(async (_req, res) => res.json(successResponse(await unitService.list()))));
router.post('/', validate(requestSchemas.unitCreate), asyncHandler(async (req, res) => res.status(201).json(successResponse(await unitService.create(req.body)))));
router.patch('/:id', validateUuidParam, validate(requestSchemas.unitUpdate), asyncHandler(async (req, res) => res.json(successResponse(await unitService.update(req.params.id, req.body)))));
router.delete('/:id', validateUuidParam, asyncHandler(async (req, res) => { await unitService.deactivate(req.params.id); res.status(204).end(); }));
router.get('/conversions', asyncHandler(async (_req, res) => res.json(successResponse(await unitService.listConversions()))));
router.post('/conversions', validate(requestSchemas.unitConversionCreate), asyncHandler(async (req, res) => res.status(201).json(successResponse(await unitService.createConversion(req.body)))));
router.delete('/conversions/:id', validateUuidParam, asyncHandler(async (req, res) => { await unitService.deleteConversion(req.params.id); res.status(204).end(); }));
export default router;
