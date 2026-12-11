import { redis } from '../config/redis.js';
import { AppError } from '../utils/errors.js';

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
