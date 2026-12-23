// Prints Sequelize model definitions for the given tables, read from the migrated test database.
//   node scripts/dev/generate-models-from-db.cjs table_a table_b ...   (prints to stdout)
//   node scripts/dev/generate-models-from-db.cjs --json table_a ...    (machine-readable: name, table, attributes)
// Rules:
// - created_at/updated_at become Sequelize timestamps (underscored) and are left out of the attributes.
// - Literal defaults are copied; now()/CURRENT_TIMESTAMP become DataTypes.NOW and gen_random_uuid() becomes UUIDV4.
//   Any other expression default makes the attribute nullable on the model side, so Model.create can omit it
//   and let the database fill it in.
// - Tables without a primary key are skipped (Sequelize would invent an id column).
const pg = require('pg');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..', '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

const args = process.argv.slice(2);
const asJson = args[0] === '--json';
const tables = asJson ? args.slice(1) : args;
const database = process.env.TEST_DATABASE || `${process.env.DATABASE}_test`;

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase());
function singular(word) {
  if (/ies$/.test(word)) return word.replace(/ies$/, 'y');
  if (/(ss|us|sis)$/.test(word)) return word;
  if (/(ch|sh|x|ss)es$/.test(word)) return word.replace(/es$/, '');
  if (/s$/.test(word)) return word.replace(/s$/, '');
  return word;
}
const modelName = (table) => {
  const parts = table.split('_');
  parts[parts.length - 1] = singular(parts[parts.length - 1]);
  return pascal(parts.join('_'));
};

function dataType(col) {
  const t = col.data_type;
  if (t === 'ARRAY') {
    const inner = dataType({ data_type: col.udt_name.replace(/^_/, ''), character_maximum_length: null });
    return `DataTypes.ARRAY(${inner})`;
  }
  switch (t) {
    case 'uuid': return 'DataTypes.UUID';
    case 'character varying': case 'varchar': return col.character_maximum_length ? `DataTypes.STRING(${col.character_maximum_length})` : 'DataTypes.STRING';
    case 'character': case 'bpchar': return col.character_maximum_length ? `DataTypes.CHAR(${col.character_maximum_length})` : 'DataTypes.CHAR';
    case 'text': return 'DataTypes.TEXT';
    case 'integer': case 'int4': return 'DataTypes.INTEGER';
    case 'smallint': case 'int2': return 'DataTypes.SMALLINT';
    case 'bigint': case 'int8': return 'DataTypes.BIGINT';
    case 'numeric': return col.numeric_precision ? `DataTypes.DECIMAL(${col.numeric_precision}, ${col.numeric_scale ?? 0})` : 'DataTypes.DECIMAL';
    case 'boolean': case 'bool': return 'DataTypes.BOOLEAN';
    case 'timestamp with time zone': case 'timestamptz': case 'timestamp without time zone': return 'DataTypes.DATE';
    case 'date': return 'DataTypes.DATEONLY';
    case 'time without time zone': case 'time': return 'DataTypes.TIME';
    case 'jsonb': return 'DataTypes.JSONB';
    case 'json': return 'DataTypes.JSON';
    case 'double precision': case 'float8': return 'DataTypes.DOUBLE';
    case 'real': case 'float4': return 'DataTypes.REAL';
    case 'bytea': return 'DataTypes.BLOB';
    case 'inet': return 'DataTypes.INET';
    case 'citext': return 'DataTypes.CITEXT';
    case 'tsvector': return 'DataTypes.TSVECTOR';
    default: throw new Error(`Unsupported type ${t} (${col.table_name}.${col.column_name})`);
  }
}

function defaultOf(col) {
  const d = col.column_default;
  if (d == null) return { kind: 'none' };
  if (/^nextval\(/.test(d)) return { kind: 'serial' };
  if (/^(now\(\)|CURRENT_TIMESTAMP)$/i.test(d)) return { kind: 'code', code: 'DataTypes.NOW' };
  if (/^gen_random_uuid\(\)$/.test(d)) return { kind: 'code', code: 'DataTypes.UUIDV4' };
  if (/^(true|false)$/.test(d)) return { kind: 'code', code: d };
  if (/^-?\d+(\.\d+)?$/.test(d)) return { kind: 'code', code: col.data_type === 'bigint' || col.data_type === 'numeric' ? `'${d}'` : d };
  let m = /^\(?'(-?\d+(?:\.\d+)?)'::numeric\)?$/.exec(d) || /^\((-?\d+(?:\.\d+)?)\)$/.exec(d);
  if (m) return { kind: 'code', code: `'${m[1]}'` };
  m = /^'((?:[^']|'')*)'::(character varying|text|bpchar|character)$/.exec(d);
  if (m) return { kind: 'code', code: JSON.stringify(m[1].replace(/''/g, "'")).replace(/^"|"$/g, "'").replace(/\\"/g, '"') };
  m = /^'((?:[^']|'')*)'::jsonb?$/.exec(d);
  if (m) return { kind: 'code', code: m[1].replace(/''/g, "'") };
  if (/^'\{\}'::/.test(d) || /^ARRAY\[\]::/.test(d)) return { kind: 'code', code: '[]' };
  return { kind: 'expression', sql: d };
}

(async () => {
  const client = new pg.Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database
  });
  await client.connect();
  const out = [];
  const json = [];
  for (const table of tables) {
    const { rows: cols } = await client.query(
      `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default, character_maximum_length,
              numeric_precision, numeric_scale, is_generated
       FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, [table]);
    if (!cols.length) { console.error(`-- table ${table} not found`); continue; }
    const { rows: pk } = await client.query(
      `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary`, [table]);
    if (!pk.length) { console.error(`-- table ${table} has no primary key; skipped`); continue; }
    const pkCols = new Set(pk.map((r) => r.attname));
    const names = new Set(cols.map((c) => c.column_name));
    const hasCreated = names.has('created_at');
    const hasUpdated = names.has('updated_at');
    const lines = [];
    const attributes = {};
    for (const col of cols) {
      if ((col.column_name === 'created_at' && hasCreated) || (col.column_name === 'updated_at' && hasUpdated)) continue;
      const attr = camel(col.column_name);
      const parts = [`type: ${dataType(col)}`];
      const def = defaultOf(col);
      if (pkCols.has(col.column_name)) {
        parts.push('primaryKey: true');
        if (def.kind === 'serial') parts.push('autoIncrement: true');
      }
      const nullable = col.is_nullable === 'YES' || def.kind === 'expression' || def.kind === 'serial' || col.is_generated === 'ALWAYS';
      if (!pkCols.has(col.column_name)) parts.push(`allowNull: ${nullable}`);
      if (def.kind === 'code') parts.push(`defaultValue: ${def.code}`);
      if (attr !== col.column_name) parts.push(`field: '${col.column_name}'`);
      lines.push(`  ${attr}: { ${parts.join(', ')} }`);
      attributes[attr] = { field: col.column_name, allowNull: nullable || pkCols.has(col.column_name), hasDefault: def.kind !== 'none' };
    }
    let timestampOption = 'timestamps: false';
    if (hasCreated && hasUpdated) timestampOption = 'timestamps: true';
    else if (hasCreated) timestampOption = 'timestamps: true, updatedAt: false';
    else if (hasUpdated) timestampOption = 'timestamps: true, createdAt: false';
    const name = modelName(table);
    out.push(`export const ${name} = sequelize.define('${name}', {\n${lines.join(',\n')}\n}, { tableName: '${table}', underscored: true, ${timestampOption} });`);
    json.push({ name, table, attributes, createdAt: hasCreated, updatedAt: hasUpdated });
  }
  await client.end();
  console.log(asJson ? JSON.stringify(json, null, 1) : out.join('\n\n'));
})().catch((error) => { console.error(error); process.exit(1); });
