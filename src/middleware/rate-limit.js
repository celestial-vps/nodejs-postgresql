import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { redis } from '../config/redis.js';
import { AppError } from '../utils/errors.js';

/**
 * Rate-limit bucket for an API request: the signed-in user when the request carries a validly signed access token,
 * otherwise the client IP. Per user, because the cashiers of one store usually share one public IP (NAT) and would
 * otherwise share one bucket. The signature is checked (HMAC only, no Redis or DB): an unverified `sub` could be
 * forged to get a fresh bucket per request. Revocation is not checked here; `authenticate` still rejects revoked
 * tokens, and a revoked token only spends its own user's bucket.
 */
export function userOrIpKey(request) {
  const header = request.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    try {
      const { sub } = jwt.verify(header.slice(7), config.JWT_ACCESS_SECRET, { issuer: 'retail-pos' });
      if (typeof sub === 'string' && sub) return `user:${sub}`;
    } catch {
      // Expired or invalid token: count it against the IP like an anonymous request.
    }
  }
  return `ip:${request.ip}`;
}

const incrementScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;
const localBuckets = new Map();
const redisTimeoutMs = 100;

function incrementLocal(key, windowSeconds) {
  const now = Date.now();
  let bucket = localBuckets.get(key);
  if (!bucket || bucket.expiresAt <= now) {
    bucket = { count: 0, expiresAt: now + windowSeconds * 1000 };
    localBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (localBuckets.size > 10000) {
    for (const [bucketKey, value] of localBuckets) {
      if (value.expiresAt <= now) localBuckets.delete(bucketKey);
    }
  }
  return bucket.count;
}

async function incrementWithRedisTimeout(redisKey, windowSeconds) {
  let timer;
  try {
    return await Promise.race([
      redis.eval(incrementScript, 1, redisKey, windowSeconds),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(undefined), redisTimeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function redisRateLimit({ keyPrefix, limit, windowSeconds, key = (request) => request.ip }) {
  return async (request, response, next) => {
    const redisKey = `${keyPrefix}:${key(request)}`;
    let count;
    if (redis.status === 'ready') {
      try {
        count = await incrementWithRedisTimeout(redisKey, windowSeconds);
      } catch {
        count = undefined;
      }
    }
    if (count === undefined) count = incrementLocal(redisKey, windowSeconds);
    response.set('RateLimit-Limit', String(limit));
    response.set('RateLimit-Remaining', String(Math.max(0, limit - count)));
    if (count > limit) return next(new AppError(429, 'RATE_LIMITED', 'Too many requests'));
    return next();
  };
}
