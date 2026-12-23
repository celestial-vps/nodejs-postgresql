// Runs integration tests against a dedicated PostgreSQL database.
//   npm run test:integration            (every suite)
//   npm run test:integration -- vat     (only suites whose file name contains "vat")
// The database name is TEST_DATABASE, or "<DATABASE>_test". It is created if missing and migrated,
// then every file in integration-tests/ runs with DATABASE pointing at it. The development database
// is never touched: the script refuses to run unless the target name ends with "_test".
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);

const mainDatabase = process.env.DATABASE;
const testDatabase = process.env.TEST_DATABASE || `${mainDatabase}_test`;
if (!/^[a-z0-9_]+_test$/i.test(testDatabase) || testDatabase === mainDatabase) {
  console.error(`Refusing to run: test database "${testDatabase}" must end with "_test" and differ from DATABASE.`);
  process.exit(1);
}

const connection = {
  host: process.env.DB_HOST,
  // Same default as src/config/env.js.
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD
};

const admin = new pg.Client({ ...connection, database: 'postgres' });
await admin.connect();
const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [testDatabase]);
if (!rowCount) {
  // Identifier cannot be parameterised; the name was validated against ^[a-z0-9_]+_test$ above.
  await admin.query(`CREATE DATABASE "${testDatabase}"`);
  console.info(`Created database ${testDatabase}`);
}
await admin.end();

const env = { ...process.env, DATABASE: testDatabase, NODE_ENV: 'test' };
const migrate = spawnSync(process.execPath, ['scripts/migrate.js'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

// Optional arguments filter the suites by file name, e.g. `npm run test:integration -- governance`.
const filters = process.argv.slice(2);
const files = readdirSync(`${root}integration-tests`)
  .filter((name) => name.endsWith('.integration.js') && (!filters.length || filters.some((filter) => name.includes(filter))))
  .map((name) => `integration-tests/${name}`);
if (!files.length) {
  // node --test without files would silently run the unit tests instead.
  console.error(`No integration suite matches: ${filters.join(', ')}`);
  process.exit(1);
}
// Module mocks let tests replace the Redis-backed authentication middleware (see integration-tests/helpers.js).
const run = spawnSync(process.execPath, ['--test', '--experimental-test-module-mocks', '--test-concurrency=1', ...files], { cwd: root, env, stdio: 'inherit' });
process.exit(run.status ?? 1);
