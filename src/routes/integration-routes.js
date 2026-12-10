import { Router } from 'express';
import Joi from 'joi';
import { authenticate, authorize } from '../middleware/auth.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';
import { sequelize } from '../config/database.js';
import { integrationService } from '../services/integration-service.js';
import { createApiKey, createWebhook, listApiKeys, listDeliveries, listWebhooks, retryDelivery, revokeApiKey, updateWebhook } from '../controllers/integration-controller.js';

const router = Router();
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const validate = (schema) => (req, _res, next) => {
  const { value, error } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return next(new AppError(400, 'VALIDATION_ERROR', error.details.map((item) => item.message).join('; ')));
  req.body = value; return next();
};
router.use(authenticate, authorize('admin'));
router.get('/status', asyncHandler(async (_req, res) => {
  const [rows] = await sequelize.query(`SELECT (SELECT count(*)::int FROM integration_api_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now())) AS "activeApiKeys",
    (SELECT count(*)::int FROM integration_webhook_endpoints WHERE active=true) AS "activeWebhooks",
    (SELECT count(*)::int FROM integration_webhook_deliveries WHERE status IN ('failed','pending')) AS "pendingDeliveries"`);
  res.json({ message: 'Success', data: rows[0] });
}));
router.get('/api-keys', listApiKeys);
router.post('/api-keys', validate(Joi.object({ name: Joi.string().trim().min(2).max(120).required(), scopes: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9:._-]{1,79}$/)).max(50).default([]), rateLimitPerMinute: Joi.number().integer().min(1).max(10000).default(120), expiresAt: Joi.date().iso().greater('now').allow(null).default(null) })), createApiKey);
router.delete('/api-keys/:id', asyncHandler(async (req, _res, next) => { const { error } = uuid.validate(req.params.id); if (error) return next(new AppError(400, 'INVALID_ID', 'ID tidak valid')); return next(); }), revokeApiKey);
router.get('/webhooks', listWebhooks);
router.post('/webhooks', validate(Joi.object({ name: Joi.string().trim().min(2).max(120).required(), url: Joi.string().uri({ scheme: ['https'] }).max(2000).required(), secret: Joi.string().min(24).max(160).allow('').default(''), events: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/)).min(1).max(100).required() })), createWebhook);
router.patch('/webhooks/:id', validate(Joi.object({ name: Joi.string().trim().min(2).max(120), url: Joi.string().uri({ scheme: ['https'] }).max(2000), events: Joi.array().items(Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/)).min(1).max(100), active: Joi.boolean() }).min(1)), updateWebhook);
router.post('/webhooks/:id/dispatch', asyncHandler(async (req, _res, next) => { const { error } = uuid.validate(req.params.id); if (error) return next(new AppError(400, 'INVALID_ID', 'ID tidak valid')); return next(); }), validate(Joi.object({ eventName: Joi.string().pattern(/^[a-z][a-z0-9_.-]{1,119}$/).required(), payload: Joi.object().required() })), asyncHandler(async (req, res) => res.json({ message: 'Success', data: await integrationService.dispatch(req.body.eventName, req.body.payload, req.params.id) })));
router.get('/deliveries', listDeliveries);
router.post('/deliveries/:id/retry', retryDelivery);
export default router;
