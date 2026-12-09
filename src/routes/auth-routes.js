import { Router } from 'express';
import {
  completeMfaLogin,
  confirmMfaEnrollment,
  disableMfa,
  getMfaStatus,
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

const router = Router();

router.post('/register', redisRateLimit({ keyPrefix: 'rate:register', limit: 10, windowSeconds: 60 }), validate(requestSchemas.userRegister), register);
router.post('/register/customer', redisRateLimit({ keyPrefix: 'rate:register:customer', limit: 10, windowSeconds: 60 }), validate(requestSchemas.customerRegister), registerCustomerAccount);
router.post('/login', redisRateLimit({ keyPrefix: 'rate:login', limit: 10, windowSeconds: 60 }), validate(requestSchemas.login), login);
router.post('/login/mfa', redisRateLimit({ keyPrefix: 'rate:login:mfa', limit: 5, windowSeconds: 60 }), validate(requestSchemas.loginMfa), completeMfaLogin);
router.post('/refresh', redisRateLimit({ keyPrefix: 'rate:refresh', limit: 20, windowSeconds: 60 }), validate(requestSchemas.refresh), refresh);
router.post('/logout', authenticate, logout);
router.get('/mfa', authenticate, getMfaStatus);
router.post('/mfa/enrollment', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:enroll', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaEnrollmentStart), startMfaEnrollment);
router.post('/mfa/enrollment/confirm', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:confirm', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaCode), confirmMfaEnrollment);
router.post('/mfa/recovery-codes', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:recovery', limit: 3, windowSeconds: 300 }), validate(requestSchemas.mfaRecoveryCodes), regenerateMfaRecoveryCodes);
router.post('/mfa/disable', authenticate, redisRateLimit({ keyPrefix: 'rate:mfa:disable', limit: 5, windowSeconds: 300 }), validate(requestSchemas.mfaDisable), disableMfa);
router.get('/sessions', authenticate, listSessions);
router.delete('/sessions/:id', authenticate, validateUuidParam, revokeOwnSession);

export default router;
