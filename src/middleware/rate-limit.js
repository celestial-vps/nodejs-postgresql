import { redis } from '../config/redis.js';
import { AppError } from '../utils/errors.js';

const incrementScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

export function redisRateLimit({ keyPrefix, limit, windowSeconds, key = (request) => request.ip }) {
  return async (request, response, next) => {
    try {
      const count = await redis.eval(incrementScript, 1, `${keyPrefix}:${key(request)}`, windowSeconds);
      response.set('RateLimit-Limit', String(limit));
      response.set('RateLimit-Remaining', String(Math.max(0, limit - count)));
      if (count > limit) return next(new AppError(429, 'RATE_LIMITED', 'Too many requests'));
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
