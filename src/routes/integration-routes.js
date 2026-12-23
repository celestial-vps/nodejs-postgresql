import { Router } from 'express';
import Joi from 'joi';
import { authenticate, authorize } from '../middleware/auth.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';
import { integrationService } from '../services/integration-service.js';
import { courierWebhookService } from '../services/courier-webhook-service.js';
import { createApiKey, createWebhook, getIntegrationStatus, listApiKeys, listDeliveries, listWebhooks, retryDelivery, revokeApiKey, updateWebhook } from '../controllers/integration-controller.js';

const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const validate = (schema) => (req, _res, next) => {
  const { value, error } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return next(new AppError(400, 'VALIDATION_ERROR', error.details.map((item) => item.message).join('; ')));
  req.body = value; return next();
};
router.use(authenticate, authorize('admin'));
router.get('/status', getIntegrationStatus);
router.get('/api-keys', listApiKeys);
router.post('/api-keys', validate(Joi.object({ name: Joi.string().trim().min(2).max(120).required(), scopes: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9:._-]{1,79}$/)).max(50).default([]), rateLimitPerMinute: Joi.number().integer().min(1).max(10000).default(120), expiresAt: Joi.date().iso().greater('now').allow(null).default(null) })), createApiKey);
router.delete('/api-keys/:id', asyncHandler(async (req, _res, next) => { const { error } = uuid.validate(req.params.id); if (error) return next(new AppError(400, 'INVALID_ID', 'ID tidak valid')); return next(); }), revokeApiKey);
router.get('/webhooks', listWebhooks);
router.post('/webhooks', validate(Joi.object({ name: Joi.string().trim().min(2).max(120).required(), url: Joi.string().uri({ scheme: ['https'] }).max(2000).required(), secret: Joi.string().min(24).max(160).allow('').default(''), events: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/)).min(1).max(100).required() })), createWebhook);
router.patch('/webhooks/:id', validate(Joi.object({ name: Joi.string().trim().min(2).max(120), url: Joi.string().uri({ scheme: ['https'] }).max(2000), events: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/)).min(1).max(100), active: Joi.boolean() }).min(1)), updateWebhook);
router.post('/webhooks/:id/dispatch', asyncHandler(async (req, _res, next) => { const { error } = uuid.validate(req.params.id); if (error) return next(new AppError(400, 'INVALID_ID', 'ID tidak valid')); return next(); }), validate(Joi.object({ eventName: Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/).required(), payload: Joi.object().required() })), asyncHandler(async (req, res) => res.json({ message: 'Success', data: await integrationService.dispatch(req.body.eventName, req.body.payload, req.params.id) })));
router.get('/deliveries', listDeliveries);
router.post('/deliveries/:id/retry', retryDelivery);
router.get('/carrier-events', asyncHandler(async (req, res) => {
  const schema = Joi.object({ limit: Joi.number().integer().min(1).max(500).default(100), status: Joi.string().valid('received','processed','unmatched','failed') });
  const { value, error } = schema.validate(req.query, { abortEarly: false, convert: true });
  if (error) throw new AppError(400, 'VALIDATION_ERROR', error.details.map((item) => item.message).join('; '));
  res.json({ message: 'Success', data: await courierWebhookService.listEvents(value) });
}));
router.post('/carrier-events/:id/replay', asyncHandler(async (req, res) => {
  const { error } = uuid.validate(req.params.id);
  if (error) throw new AppError(400, 'INVALID_ID', 'ID tidak valid');
  const result = await courierWebhookService.replay(req.params.id);
  if (!result) throw new AppError(404, 'CARRIER_EVENT_NOT_FOUND', 'Event kurir tidak ditemukan');
  res.json({ message: 'Success', data: result });
}));
export default router;
