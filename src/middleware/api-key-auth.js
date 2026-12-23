import { createHash } from 'node:crypto';
import { IntegrationRepository } from '../repositories/integration-repository.js';
import { redis } from '../config/redis.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';

const apiKeys = new IntegrationRepository();
const limitScript = `local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return count`;

export const apiKeyAuthenticate = (...requiredScopes) => asyncHandler(async (request, response, next) => {
  const token = request.get('x-api-key');
  if (!token || token.length > 160) throw new AppError(401, 'API_KEY_REQUIRED', 'Valid API key is required');
  const secretHash = createHash('sha256').update(token).digest('hex');
  const found = await apiKeys.findUsableApiKey(secretHash);
  if (!found) throw new AppError(401, 'API_KEY_INVALID', 'Valid API key is required');
  const key = { id: found.id, scopes: found.scopes, rateLimit: found.rateLimitPerMinute };
  if (requiredScopes.some((scope) => !key.scopes.includes(scope))) throw new AppError(403, 'API_SCOPE_REQUIRED', 'API key lacks a required scope');
  const count = await redis.eval(limitScript, 1, `rate:api-key:${key.id}`, 60);
  response.set('RateLimit-Limit', String(key.rateLimit));
  response.set('RateLimit-Remaining', String(Math.max(0, key.rateLimit - count)));
  if (count > key.rateLimit) throw new AppError(429, 'RATE_LIMITED', 'API key request limit exceeded');
  request.apiKey = { id: key.id, scopes: key.scopes };
  void apiKeys.touchApiKey(key.id).catch(() => {});
  return next();
});
