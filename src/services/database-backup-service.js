import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, open, readdir, realpath, stat, unlink } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { writeErrorLog } from '../utils/error-logger.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';
import { fileURLToPath } from 'node:url';

const executeFile = promisify(execFile);
const repositoryRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const backupFilenamePattern = /^retail-pos-backup-(\d+)-([0-9a-f-]{36})\.dump$/;
const dayInMilliseconds = 24 * 60 * 60 * 1000;

function assertBackupDirectoryIsExternal(directory) {
  const relativePath = relative(repositoryRoot, resolve(directory));
  if (!relativePath || relativePath === '..' || (!relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))) {
    throw new Error('Database backup directory must be outside the application repository.');
  }
}

function connectionParts(databaseConfig) {
  if (typeof databaseConfig === 'string') {
    const url = new URL(databaseConfig);
    return {
      host: url.hostname,
      port: url.port || '5432',
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)),
      sslmode: url.searchParams.get('sslmode')
    };
  }
  return {
    host: databaseConfig.host,
    port: String(databaseConfig.port ?? 5432),
    username: databaseConfig.username,
    password: databaseConfig.password,
    database: databaseConfig.database,
    sslmode: databaseConfig.sslmode
  };
}

function pgClientOptions(databaseConfig, database) {
  if (typeof databaseConfig === 'string') {
    const url = new URL(databaseConfig);
    url.pathname = `/${encodeURIComponent(database)}`;
    return { connectionString: url.toString() };
  }
  const parts = connectionParts(databaseConfig);
  return {
    host: parts.host,
    port: Number(parts.port),
    user: parts.username,
    password: parts.password,
    database
  };
}

function pgCommandEnvironment(databaseConfig, database) {
  const parts = connectionParts(databaseConfig);
  const environment = {
    ...process.env,
    PGHOST: parts.host,
    PGPORT: parts.port,
    PGUSER: parts.username,
    PGDATABASE: database
  };
  if (parts.password) environment.PGPASSWORD = parts.password;
  if (parts.sslmode) environment.PGSSLMODE = parts.sslmode;
  return environment;
}

async function dumpDatabase(databaseConfig, destination, binary = 'pg_dump') {
  const parts = connectionParts(databaseConfig);
  await executeFile(binary, [
    '--format=custom',
    '--file', destination,
    '--host', parts.host,
    '--port', parts.port,
    '--username', parts.username,
    '--dbname', parts.database
  ], {
    env: pgCommandEnvironment(databaseConfig, parts.database),
    windowsHide: true,
    maxBuffer: 1024 * 1024
  });
}

async function restoreDump(databaseConfig, database, backupPath, binary = 'pg_restore') {
  const parts = connectionParts(databaseConfig);
  await executeFile(binary, [
    '--exit-on-error',
    '--no-owner',
    '--no-acl',
    '--dbname', database,
    backupPath
  ], {
    env: pgCommandEnvironment(databaseConfig, database),
    windowsHide: true,
    maxBuffer: 1024 * 1024
  });
}

async function ignoreMissingFile(operation) {
  try {
    await operation();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

export function createDatabaseBackupService({
  directory = config.databaseBackup.directory,
  retentionDays = config.databaseBackup.retentionDays,
  backupCron = config.databaseBackup.cron,
  restoreTestCron = config.databaseBackup.restoreTestCron,
  dumpBinary = config.databaseBackup.pgDumpPath,
  restoreBinary = config.databaseBackup.pgRestorePath,
  timezone = config.databaseBackup.timezone,
  databaseConfig = config.databaseConfig,
  dump = dumpDatabase,
  restore = restoreDump,
  clientFactory = (options) => new Client(options),
  clock = () => new Date(),
  log = logger
} = {}) {
  const backupDirectory = resolve(directory);
  assertBackupDirectoryIsExternal(backupDirectory);

  async function getBackupDirectory() {
    try {
      const actualDirectory = await realpath(backupDirectory);
      assertBackupDirectoryIsExternal(actualDirectory);
      return actualDirectory;
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function listBackups() {
    const actualDirectory = await getBackupDirectory();
    if (!actualDirectory) return [];
    const entries = await readdir(actualDirectory, { withFileTypes: true });

    const backups = [];
    for (const entry of entries) {
      const match = backupFilenamePattern.exec(entry.name);
      if (!entry.isFile() || !match) continue;
      const path = resolve(actualDirectory, entry.name);
      const details = await stat(path);
      backups.push({
        fileName: entry.name,
        sizeBytes: details.size,
        createdAt: details.mtime.toISOString()
      });
    }
    return backups.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async function pruneExpiredBackups(now = clock(), actualDirectory) {
    const directoryPath = actualDirectory ?? await getBackupDirectory();
    if (!directoryPath) return 0;
    const entries = await readdir(directoryPath, { withFileTypes: true });
    const cutoff = now.getTime() - retentionDays * dayInMilliseconds;
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isFile() || !backupFilenamePattern.test(entry.name)) continue;
      const path = resolve(directoryPath, entry.name);
      const details = await stat(path);
      if (details.mtimeMs < cutoff) {
        await unlink(path);
        removed += 1;
      }
    }
    return removed;
  }

  async function createBackup() {
    await mkdir(backupDirectory, { recursive: true });
    const actualDirectory = await getBackupDirectory();
    if (!actualDirectory) throw new Error('Database backup directory is unavailable after creation.');
    const now = clock();
    const fileName = `retail-pos-backup-${now.getTime()}-${randomUUID()}.dump`;
    const path = resolve(actualDirectory, fileName);
    const reservation = await open(path, 'wx');
    await reservation.close();

    try {
      await dump(databaseConfig, path, dumpBinary);
      const details = await stat(path);
      if (!details.isFile() || details.size === 0) {
        throw new Error('PostgreSQL backup command produced an empty or invalid file.');
      }
      const removedExpired = await pruneExpiredBackups(now, actualDirectory);
      return {
        fileName,
        sizeBytes: details.size,
        createdAt: details.mtime.toISOString(),
        removedExpired
      };
    } catch (error) {
      let cleanupError;
      try {
        await unlink(path);
      } catch (unlinkError) {
        if (unlinkError?.code !== 'ENOENT') cleanupError = unlinkError;
      }
      if (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Backup failed and its incomplete file could not be removed.');
      }
      throw error;
    }
  }

  async function testRestore() {
    const [backup] = await listBackups();
    if (!backup) throw new Error('No database backup is available for restore testing.');

    const actualDirectory = await getBackupDirectory();
    if (!actualDirectory) throw new Error('Database backup directory is unavailable for restore testing.');
    const backupPath = resolve(actualDirectory, backup.fileName);
    const testDatabase = `retail_pos_restore_test_${randomUUID().replaceAll('-', '')}`;
    const adminClient = clientFactory(pgClientOptions(databaseConfig, 'postgres'));
    let connected = false;
    let created = false;
    let result;
    let operationError;
    let cleanupError;

    try {
      await adminClient.connect();
      connected = true;
      await adminClient.query(`CREATE DATABASE "${testDatabase}"`);
      created = true;
      await restore(databaseConfig, testDatabase, backupPath, restoreBinary);

      const restoredClient = clientFactory(pgClientOptions(databaseConfig, testDatabase));
      try {
        await restoredClient.connect();
        const verification = await restoredClient.query(
          "SELECT COUNT(*)::int AS table_count FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"
        );
        const tableCount = Number(verification.rows[0]?.table_count ?? 0);
        if (tableCount === 0) throw new Error('Restore test completed but found no application tables.');
        result = {
          backupFileName: backup.fileName,
          restoredTableCount: tableCount,
          testedAt: clock().toISOString()
        };
      } finally {
        await restoredClient.end();
      }
    } catch (error) {
      operationError = error;
    }

    if (created) {
      try {
        await adminClient.query(`DROP DATABASE "${testDatabase}" WITH (FORCE)`);
      } catch (error) {
        cleanupError = error;
      }
    }
    if (connected) {
      try {
        await adminClient.end();
      } catch (error) {
        cleanupError = cleanupError
          ? new AggregateError([cleanupError, error], 'Restore test database connection cleanup failed.')
          : error;
      }
    }

    if (operationError && cleanupError) {
      throw new AggregateError([operationError, cleanupError], 'Restore test failed and its temporary database cleanup was incomplete.');
    }
    if (cleanupError) throw cleanupError;
    if (operationError) throw operationError;
    return result;
  }

  async function getStatus() {
    return {
      directory: backupDirectory,
      retentionDays,
      backupCron,
      restoreTestCron,
      timezone,
      backups: await listBackups()
    };
  }

  function start() {
    const recordFailure = (error, task) => {
      log.error({ err: error, task }, 'scheduled database maintenance failed');
      void operationsMonitoringService.alertJobFailure(error, `database-${task}`);
      void writeErrorLog(error, { method: 'SCHEDULED', path: `/monitoring/backups/${task}` })
        .catch((logError) => log.error({ err: logError, task }, 'failed to write scheduled maintenance error log'));
    };
    const backupTask = schedule(backupCron, () => {
      void createBackup().then((backup) => {
        log.info({ fileName: backup.fileName, sizeBytes: backup.sizeBytes }, 'scheduled database backup completed');
      }).catch((error) => {
        recordFailure(error, 'backup');
      });
    }, { timezone, noOverlap: true });

    const restoreTask = schedule(restoreTestCron, () => {
      void testRestore().then((result) => {
        log.info({ backupFileName: result.backupFileName, restoredTableCount: result.restoredTableCount }, 'scheduled database restore test completed');
      }).catch((error) => {
        recordFailure(error, 'restore-test');
      });
    }, { timezone, noOverlap: true });

    return {
      stop() {
        backupTask.stop();
        restoreTask.stop();
      }
    };
  }

  return {
    createBackup,
    listBackups,
    getStatus,
    testRestore,
    start,
    pruneExpiredBackups
  };
}

export const databaseBackupService = createDatabaseBackupService();
