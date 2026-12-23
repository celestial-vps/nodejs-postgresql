// Adds table columns that a hand-written model does not map yet, as nullable attributes typed from the migrated
// schema (see generate-models-from-db.cjs). Database defaults still apply because unset attributes are not inserted.
//   node scripts/dev/add-missing-model-columns.cjs <table-columns.json>
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const columns = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const file = 'src/config/models.js';
let text = fs.readFileSync(file, 'utf8');
const crlf = text.includes('\r\n');
text = text.replace(/\r\n/g, '\n');
(async () => {
  const models = await import(`file://${process.cwd().replace(/\\/g, '/')}/${file}`);
  for (const [name, model] of Object.entries(models)) {
    if (!model || typeof model.getTableName !== 'function') continue;
    const table = model.getTableName();
    const tableName = typeof table === 'string' ? table : table.tableName;
    const fields = new Set(Object.values(model.rawAttributes).map((attribute) => attribute.field));
    const missing = (columns[tableName] ?? []).filter((column) => !fields.has(column));
    if (!missing.length) continue;
    const generated = execFileSync('node', ['scripts/dev/generate-models-from-db.cjs', tableName], { encoding: 'utf8' });
    // Timestamp columns are left out by the generator; describe them here.
    const lines = missing.map((column) => {
      const camel = column.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
      const line = generated.split('\n').find((candidate) => candidate.trim().startsWith(`${camel}:`));
      const definition = line
        ? line.trim().replace(/,$/, '').replace(/allowNull: false/, 'allowNull: true')
        : `${camel}: { type: DataTypes.DATE, allowNull: true, field: '${column}' }`;
      return `  ${definition}`;
    });
    const anchor = new RegExp(`(\\n)(\\}, \\{\\s*tableName: '${tableName}'|\\}, \\{\\n\\s*tableName: '${tableName}')`);
    const define = text.indexOf(`export const ${name} = sequelize.define(`);
    if (define < 0) throw new Error(`no definition for ${name}`);
    const rest = text.slice(define);
    const match = anchor.exec(rest);
    if (!match) throw new Error(`no attribute block end for ${name}`);
    const at = define + match.index;
    const before = text.slice(0, at).replace(/\s*$/, '');
    text = `${before},\n  // Columns added by later migrations.\n${lines.join(',\n')}${text.slice(at)}`;
    console.log(`${name}: ${missing.join(', ')}`);
  }
  fs.writeFileSync(file, crlf ? text.replace(/\n/g, '\r\n') : text);
})().catch((error) => { console.error(error); process.exit(1); });
