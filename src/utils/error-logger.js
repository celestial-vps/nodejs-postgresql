import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultLogPath = fileURLToPath(new URL('../../logs/error.log', import.meta.url));

export async function writeErrorLog(error, request, logPath = process.env.ERROR_LOG_PATH || defaultLogPath) {
  const destination = resolve(logPath);
  const entry = {
    timestamp: new Date().toISOString(),
    status: error.status || 500,
    method: request.method,
    path: request.path,
    name: error.name || 'Error',
    message: error.message,
    stack: error.stack
  };
  await mkdir(dirname(destination), { recursive: true });
  await appendFile(destination, `${JSON.stringify(entry)}\n`, 'utf8');
}
