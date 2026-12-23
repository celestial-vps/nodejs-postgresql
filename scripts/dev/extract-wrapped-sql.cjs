// One-off refactoring helper for services that run SQL through small helpers (select, rows, ...).
// Moves every helper call with a literal SQL into one repository and copies the helpers there.
//   node scripts/dev/extract-wrapped-sql.cjs <config.json>
// config: { service, repository, className, factory, repoVar, helpers: [{ name, lead, source, mode }] }
//   mode 'query' extracts plain <name>(SQL, options) calls such as db.query, and needs no source.
//   source is the repository method body for the helper, using this.db.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const original = fs.readFileSync(config.service, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
fs.writeFileSync(path.join(os.tmpdir(), `${path.basename(config.service)}.wrapped.backup`), original);

const methodBlocks = [];
const reserved = [];
for (const helper of config.helpers) {
  const tmp = path.join(os.tmpdir(), `wrapped-${helper.name.replace('.', '-')}.js`);
  const log = execFileSync(process.execPath, ['scripts/dev/extract-sql-to-repository.cjs', config.service, tmp, 'Tmp', helper.name, config.repoVar, helper.mode === 'query' ? 'query' : `wrap:${helper.lead ?? 0}`], { encoding: 'utf8', env: { ...process.env, RESERVED_NAMES: reserved.join(',') } });
  console.log(`${helper.name}: ${log.trim().split('\n').pop()}`);
  const generated = fs.readFileSync(tmp, 'utf8').replace(/\r\n/g, '\n');
  const body = generated.slice(generated.indexOf('  async rows(sql, replacements) {'), generated.lastIndexOf('}\n'));
  for (const m of body.matchAll(/^ {2}(\w+)\((?:\.\.\.args|options = \{\})\)/gm)) reserved.push(m[1]);
  methodBlocks.push(body.replace(/^ {2}async rows\(sql, replacements\) \{\n[\s\S]*?\n {2}\}\n/, ''));
}
const names = new Set();
for (const block of methodBlocks) for (const m of block.matchAll(/^ {2}(\w+)\((?:\.\.\.args|options = \{\})\)/gm)) {
  if (names.has(m[1])) throw new Error(`duplicate repository method ${m[1]}; rename by hand`);
  names.add(m[1]);
}
const helpers = config.helpers.filter((helper) => helper.source).map((helper) => `  ${helper.source.trim()}`).join('\n');
const repository = `import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
/**
 * SQL of ${path.basename(config.service)}, moved here unchanged. Each method runs one statement through the same helper
 * the service used before; methods are named after the service method that uses them.
 */
export class ${config.className} {
  constructor(db = sequelize) {
    this.db = db;
  }
${helpers}
${methodBlocks.join('')}}
`;
fs.writeFileSync(config.repository, repository.replace(/\n/g, eol));

let service = fs.readFileSync(config.service, 'utf8').replace(/\r\n/g, '\n');
const at = service.indexOf(`function ${config.factory}(`);
if (at < 0) throw new Error('factory not found');
let depth = 0; let i = service.indexOf('(', at);
for (; i < service.length; i += 1) { if (service[i] === '(') depth += 1; if (service[i] === ')') { depth -= 1; if (depth === 0) break; } }
const lineEnd = service.indexOf('\n', service.indexOf('{', i)) + 1;
service = `${service.slice(0, lineEnd)}  const ${config.repoVar} = new ${config.className}(db);\n${service.slice(lineEnd)}`;
const lastImport = [...service.matchAll(/^import [^\n]*\n/gm)].pop();
const insertAt = lastImport.index + lastImport[0].length;
service = `${service.slice(0, insertAt)}import { ${config.className} } from '../repositories/${path.basename(config.repository, '.js')}.js';\n${service.slice(insertAt)}`;
fs.writeFileSync(config.service, service.replace(/\n/g, eol));
execFileSync(process.execPath, ['--check', config.service]);
execFileSync(process.execPath, ['--check', config.repository]);
console.log(`wired ${config.className} (${names.size} methods)`);
