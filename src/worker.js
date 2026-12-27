// Background job process: cron, report, reminder, delivery and backup jobs without the HTTP API.
// Run with `npm run worker`, and set RUN_BACKGROUND_JOBS=false on the API so the jobs run here instead.
// Cron-style jobs should run in exactly one worker replica.
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { sequelize } from './config/database.js';
import { startBackgroundJobs } from './background-jobs.js';

let stopBackgroundJobs = async () => {};
let stopping = false;

async function shutdown(signal, exitCode = 0) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'worker shutting down');
  await stopBackgroundJobs();
  await Promise.allSettled([redis.quit(), sequelize.close()]);
  process.exitCode = exitCode;
}

async function start() {
  await sequelize.authenticate();
  await redis.connect();
  await redis.ping();
  stopBackgroundJobs = startBackgroundJobs();
  logger.info('POS worker started');
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch(async (error) => {
  logger.fatal({ err: error }, 'failed to start POS worker');
  await shutdown('startup-failure', 1);
});
