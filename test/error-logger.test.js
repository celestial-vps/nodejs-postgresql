import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { writeErrorLog } from '../src/utils/error-logger.js';

test('error log writes a structured entry without request query strings', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'retail-pos-error-log-'));
  const logPath = join(directory, 'nested', 'error.log');
  try {
    const error = new Error('Database connection failed');
    error.status = 503;
    await writeErrorLog(error, {
      method: 'GET',
      path: '/api/v1/products',
      originalUrl: '/api/v1/products?accessToken=do-not-log'
    }, logPath);

    const [entry] = (await readFile(logPath, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(entry.status, 503);
    assert.equal(entry.method, 'GET');
    assert.equal(entry.path, '/api/v1/products');
    assert.equal(entry.message, 'Database connection failed');
    assert.equal(entry.stack.includes('Database connection failed'), true);
    assert.equal(JSON.stringify(entry).includes('do-not-log'), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
