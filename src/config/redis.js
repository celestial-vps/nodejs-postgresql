import Redis from 'ioredis';
import { config } from './env.js';
import { logger } from './logger.js';

export const redis = config.redisConfig.url
  ? new Redis(config.redisConfig.url, {
      ...(config.redisConfig.password ? { password: config.redisConfig.password } : {}),
      connectTimeout: 5000,
      commandTimeout: 3000,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true
    })
  : new Redis({
      host: config.redisConfig.host,
      port: config.redisConfig.port,
      ...(config.redisConfig.password ? { password: config.redisConfig.password } : {}),
      connectTimeout: 5000,
      commandTimeout: 3000,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true
    });

redis.on('error', (error) => logger.error({ err: error }, 'redis connection error'));
