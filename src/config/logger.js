import pino from 'pino';
import { config } from './env.js';

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: [
    'req.headers.authorization',
    'req.headers.x-callback-token',
    'req.url',
    'password',
    'token',
    'refreshToken'
  ]
});
