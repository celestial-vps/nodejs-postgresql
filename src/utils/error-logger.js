import { createReadStream } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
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

export async function readRecentErrorLogs(limit = 50, logPath = process.env.ERROR_LOG_PATH || defaultLogPath) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError('Error log limit must be an integer between 1 and 100.');
  }

  const input = createReadStream(resolve(logPath), { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Infinity });
  const entries = [];

  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
          typeof entry.timestamp !== 'string' || Number.isNaN(Date.parse(entry.timestamp)) ||
          !Number.isInteger(entry.status) || typeof entry.method !== 'string' ||
          typeof entry.path !== 'string' || typeof entry.name !== 'string') {
        throw new Error('Malformed error log entry.');
      }

      entries.push({
        timestamp: entry.timestamp,
        status: entry.status,
        method: entry.method.slice(0, 12),
        path: entry.path.slice(0, 500),
        name: entry.name.slice(0, 120)
      });
      if (entries.length > limit) entries.shift();
    }
  } catch (error) {
    lines.close();
    if (error?.code === 'ENOENT') return [];
    throw error;
  }

  return entries.reverse();
}
