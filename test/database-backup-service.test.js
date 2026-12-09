import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createDatabaseBackupService } from '../src/services/database-backup-service.js';

const databaseConfig = {
  host: '127.0.0.1',
  port: 5432,
  username: 'test',
  password: 'test',
  database: 'retail_test'
};

test('database backups are created externally and expired managed dumps are pruned', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'retail-pos-backups-'));
  const now = new Date('2026-12-07T06:00:00.000Z');
  const expiredName = 'retail-pos-backup-1-12345678-1234-1234-1234-123456789012.dump';
  const unrelatedName = 'manual-backup.dump';
  try {
    const expiredPath = join(directory, expiredName);
    await writeFile(expiredPath, 'old');
    await utimes(expiredPath, new Date('2026-10-01T00:00:00.000Z'), new Date('2026-10-01T00:00:00.000Z'));
    await writeFile(join(directory, unrelatedName), 'keep');

    const service = createDatabaseBackupService({
      directory,
      retentionDays: 30,
      databaseConfig,
      clock: () => now,
      dump: async (_database, path) => writeFile(path, 'custom-format-dump')
    });

    const backup = await service.createBackup();
    const files = await readdir(directory);
    assert.equal(backup.fileName.startsWith(`retail-pos-backup-${now.getTime()}-`), true);
    assert.equal(backup.sizeBytes, 18);
    assert.equal(backup.removedExpired, 1);
    assert.equal(files.includes(expiredName), false);
    assert.equal(files.includes(unrelatedName), true);
    assert.equal(files.includes(backup.fileName), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('restore testing uses a temporary database and removes it after verification', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'retail-pos-backups-'));
  const backupName = 'retail-pos-backup-1765087200000-12345678-1234-1234-1234-123456789012.dump';
  const queries = [];
  let restoredDatabase;
  try {
    await writeFile(join(directory, backupName), 'custom-format-dump');
    const service = createDatabaseBackupService({
      directory,
      databaseConfig,
      clientFactory: (options) => ({
        async connect() {},
        async query(query) {
          queries.push({ database: options.database, query });
          return query.startsWith('SELECT')
            ? { rows: [{ table_count: 4 }] }
            : { rows: [] };
        },
        async end() {}
      }),
      restore: async (_database, database, path) => {
        restoredDatabase = database;
        assert.equal(path, join(directory, backupName));
      }
    });

    const result = await service.testRestore();
    assert.equal(result.backupFileName, backupName);
    assert.equal(result.restoredTableCount, 4);
    assert.match(restoredDatabase, /^retail_pos_restore_test_[0-9a-f]{32}$/);
    assert.equal(queries.some(({ query }) => query === `CREATE DATABASE "${restoredDatabase}"`), true);
    assert.equal(queries.some(({ query }) => query === `DROP DATABASE "${restoredDatabase}" WITH (FORCE)`), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('database backups cannot be stored inside the application repository', () => {
  assert.throws(
    () => createDatabaseBackupService({ directory: process.cwd(), databaseConfig }),
    /must be outside the application repository/
  );
});
