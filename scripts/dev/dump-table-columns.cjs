// Writes { table: [column, ...] } for every public table of the migrated test database to the given JSON file.
// convert-simple-sql.mjs uses it to expand SELECT * only when the model covers every column of the table.
//   node scripts/dev/dump-table-columns.cjs %TEMP%\table-columns.json
const fs = require('node:fs');
const path = require('node:path');
const pg = require('pg');
const root = path.resolve(__dirname, '..', '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
(async () => {
  const client = new pg.Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD, database: process.env.TEST_DATABASE || `${process.env.DATABASE}_test`
  });
  await client.connect();
  const { rows } = await client.query(`SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`);
  await client.end();
  const tables = {};
  for (const { table_name: table, column_name: column } of rows) (tables[table] ??= []).push(column);
  fs.writeFileSync(process.argv[2], JSON.stringify(tables));
  console.log(`${Object.keys(tables).length} tables`);
})().catch((error) => { console.error(error); process.exit(1); });
