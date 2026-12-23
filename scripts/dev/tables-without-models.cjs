// Lists tables referenced by SQL in the given files that have no Sequelize model yet.
//   node scripts/dev/tables-without-models.cjs src/repositories/a.js src/repositories/b.js
const fs = require('node:fs');
const modelsSrc = fs.readFileSync('src/config/models.js', 'utf8');
const modeled = new Set([...modelsSrc.matchAll(/tableName: '([a-z0-9_]+)'/g)].map((m) => m[1]));
const keywords = new Set(['select', 'lateral', 'unnest', 'generate_series', 'jsonb_to_recordset', 'jsonb_array_elements', 'json_to_recordset', 'only']);
const missing = new Map();
for (const file of process.argv.slice(2)) {
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+"?([a-z_][a-z0-9_]*)"?/gi)) {
    const table = m[1].toLowerCase();
    if (keywords.has(table) || modeled.has(table)) continue;
    if (!missing.has(table)) missing.set(table, new Set());
    missing.get(table).add(file.split(/[\\/]/).pop());
  }
}
for (const [table, files] of missing) console.log(`${table}\t${[...files].join(',')}`);
