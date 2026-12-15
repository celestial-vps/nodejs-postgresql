import { Router } from 'express';
import Joi from 'joi';
import {
  completeMfaLogin,
  confirmMfaEnrollment,
  disableMfa,
  getMfaStatus,
  getMyRolePermissions,
  listSessions,
  login,
  logout,
  regenerateMfaRecoveryCodes,
  refresh,
  register,
  registerCustomerAccount,
  revokeOwnSession,
  startMfaEnrollment
} from '../controllers/auth-controller.js';
import { authenticate } from '../middleware/auth.js';
import { redisRateLimit } from '../middleware/rate-limit.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { config } from '../config/env.js';
import { ssoService } from '../services/sso-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';

const router = Router();

router.post('/register', redisRateLimit({ keyPrefix: 'rate:register', limit: 10, windowSeconds: 60 }), validate(requestSchemas.userRegister), register);
router.post('/register/customer', redisRateLimit({ keyPrefix: 'rate:register:customer', limit: 10, windowSeconds: 60 }), validate(requestSchemas.customerRegister), registerCustomerAccount);
router.post('/login', redisRateLimit({ keyPrefix: 'rate:login', limit: 10, windowSeconds: 60 }), validate(requestSchemas.login), login);
router.post('/login/mfa', redisRateLimit({ keyPrefix: 'rate:login:mfa', limit: 5, windowSeconds: 60 }), validate(requestSchemas.loginMfa), completeMfaLogin);
router.get('/sso/providers', (_req, res) => res.json({ message: 'Success', data: ssoService.providers() }));
router.get('/sso/:provider/start', redisRateLimit({ keyPrefix: 'rate:sso:start', limit: 20, windowSeconds: 60 }), asyncHandler(async (req, res) => res.json({ message: 'Success', data: await ssoService.begin(req.params.provider) })));
router.get('/sso/:provider/callback', redisRateLimit({ keyPrefix: 'rate:sso:callback', limit: 30, windowSeconds: 60 }), asyncHandler(async (req, res) => {
  try {
    const result = await ssoService.complete(req.params.provider, req.query, { userAgent: req.get('user-agent'), ipAddress: req.ip });
    return res.redirect(302, result.redirectUrl);
  } catch (error) {
    if (!config.sso.frontendCallbackUrl) throw error;
    const callback = new URL(config.sso.frontendCallbackUrl); callback.searchParams.set('error', error instanceof AppError ? error.code : 'SSO_LOGIN_FAILED');
    return res.redirect(302, callback.toString());
  }
}));
router.post('/sso/exchange', redisRateLimit({ keyPrefix: 'rate:sso:exchange', limit: 10, windowSeconds: 60 }), validate(Joi.object({ code: Joi.string().min(32).max(200).required() })), asyncHandler(async (req, res) => {
  res.json({ message: 'Success', data: await ssoService.exchange(req.body.code) });
}));
router.post('/refresh', redisRateLimit({ keyPrefix: 'rate:refresh', limit: 20, windowSeconds: 60 }), validate(requestSchemas.refresh), refresh);
router.post('/logout', authenticate, logout);
router.get('/mfa', authenticate, getMfaStatus);
router.get('/me/permissions', authenticate, getMyRolePermissions);
router.post('/mfa/enrollment', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:enroll', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaEnrollmentStart), startMfaEnrollment);
router.post('/mfa/enrollment/confirm', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:confirm', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaCode), confirmMfaEnrollment);
router.post('/mfa/recovery-codes', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:recovery', limit: 3, windowSeconds: 300 }), validate(requestSchemas.mfaRecoveryCodes), regenerateMfaRecoveryCodes);
router.post('/mfa/disable', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:disable', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaDisable), disableMfa);
router.get('/sessions', authenticate, listSessions);
router.delete('/sessions/:id', authenticate, validateUuidParam, revokeOwnSession);

export default router;
