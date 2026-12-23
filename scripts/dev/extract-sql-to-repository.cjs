// One-off refactoring helper: moves every `<helper>(SQL, replacements)` call of a service into a repository class.
// The SQL text is copied verbatim, so behaviour does not change. Calls whose SQL interpolates `${...}` are left
// in place and reported, to be handled by hand.
//   node scripts/dev/extract-sql-to-repository.cjs <service file> <repository file> <ClassName> <helper> <repo variable> [rows|query]
// Mode `rows` (default): <helper>(SQL, replacements) returns the rows array. Mode `query`: <helper> is e.g. db.query and the
// second argument (replacements, type, plain, transaction...) is passed through unchanged as `options`.
// Mode `wrap[:n]`: <helper>(...n leading args, SQL, ...rest) becomes repository.name(...rest), and the generated method calls
// this.<helper>(SQL, ...rest); the leading args are dropped and the helper itself must be added to the repository by hand.
const fs = require('fs');
const [serviceFile, repositoryFile, className, helper, repoVar, mode = 'rows'] = process.argv.slice(2);
const source = fs.readFileSync(serviceFile, 'utf8');
const eol = source.includes('\r\n') ? '\r\n' : '\n';
const text = source.replace(/\r\n/g, '\n');

/** Index just past the string/template literal starting at `start`. */
function skipLiteral(input, start) {
  const quote = input[start];
  let i = start + 1;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\') { i += 2; continue; }
    if (quote === '`' && ch === '$' && input[i + 1] === '{') { i = skipBalanced(input, i + 1, '{', '}'); continue; }
    if (ch === quote) return i + 1;
    i += 1;
  }
  throw new Error(`Unterminated literal at ${start}`);
}
/** Index just past the bracket closing the one at `start`, skipping nested literals. */
function skipBalanced(input, start, open, close) {
  let depth = 0;
  let i = start;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '"' || ch === "'" || ch === '`') { i = skipLiteral(input, i); continue; }
    if (ch === open) depth += 1;
    if (ch === close) { depth -= 1; if (depth === 0) return i + 1; }
    i += 1;
  }
  throw new Error(`Unbalanced ${open} at ${start}`);
}
const ownerAt = (index) => {
  const before = text.slice(0, index);
  const matches = [...before.matchAll(/(?:async\s+(\w+)\s*\(|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\(|function)|(?:^|[\s,{])(\w+)\s*:\s*(?:async\s*)?(?:\(|function)|function\s+(\w+)\s*\(|^\s+(\w+)\s*\([^)]*\)\s*\{)/gm)];
  const last = matches[matches.length - 1];
  const name = last ? (last[1] || last[2] || last[3] || last[4] || last[5]) : null;
  return name && !['if', 'for', 'while', 'switch', 'catch', 'function', 'query'].includes(name) ? name : 'statement';
};
const tableOf = (sql) => {
  const match = /\b(?:FROM|INTO|UPDATE)\s+(?:hr_)?([a-z_]+)/i.exec(sql);
  return match ? match[1].replace(/_([a-z])/g, (_, c) => c.toUpperCase()).replace(/^./, (c) => c.toUpperCase()) : 'Query';
};

const calls = [];
const pattern = new RegExp(`\\b${helper.replace('.', '\\.')}\\(`, 'g');
for (const match of text.matchAll(pattern)) {
  const open = match.index + helper.length;
  let literalStart = open + 1;
  const lead = mode.startsWith('wrap:') ? Number(mode.split(':')[1]) : 0;
  for (let n = 0; n < lead; n += 1) {
    while (/\s/.test(text[literalStart])) literalStart += 1;
    while (literalStart < text.length && text[literalStart] !== ',' && text[literalStart] !== ')') literalStart += 1;
    if (text[literalStart] !== ',') { literalStart = -1; break; }
    literalStart += 1;
  }
  if (literalStart < 0) continue;
  while (/\s/.test(text[literalStart])) literalStart += 1;
  if (!['`', "'", '"'].includes(text[literalStart])) continue;
  const literalEnd = skipLiteral(text, literalStart);
  const sql = text.slice(literalStart, literalEnd);
  const callEnd = skipBalanced(text, open, '(', ')');
  const rest = text.slice(literalEnd, callEnd - 1).trim();
  const args = rest.startsWith(',') ? rest.slice(1).trim() : '';
  let fragments = [];
  let repoSql = sql;
  if (sql.includes('${')) {
    if (!process.env.ALLOW_FRAGMENTS) { console.log(`skipped (interpolated) in ${ownerAt(match.index)}`); continue; }
    // Each ${expression} becomes ${fragments[i]}; the service passes the evaluated expressions.
    let out = ''; let k = 0;
    while (k < sql.length) {
      if (sql[k] === '\\') { out += sql.slice(k, k + 2); k += 2; continue; }
      if (sql[k] === '$' && sql[k + 1] === '{') {
        const close = skipBalanced(sql, k + 1, '{', '}');
        fragments.push(sql.slice(k + 2, close - 1).trim());
        out += `\${fragments[${fragments.length - 1}]}`;
        k = close;
        continue;
      }
      out += sql[k]; k += 1;
    }
    repoSql = out;
  }
  calls.push({ start: match.index, end: callEnd, sql: repoSql, args, fragments, owner: ownerAt(match.index) });
}

const perOwner = new Map();
for (const call of calls) perOwner.set(call.owner, (perOwner.get(call.owner) ?? 0) + 1);
// RESERVED_NAMES (comma separated) lists names already taken by an earlier pass into the same repository.
const used = new Set((process.env.RESERVED_NAMES || '').split(',').filter(Boolean));
const VERBS = { SELECT: '', WITH: '', INSERT: 'Insert', UPDATE: 'Update', DELETE: 'Delete' };
const nameFor = (call) => {
  if (perOwner.get(call.owner) === 1) return call.owner;
  const verb = VERBS[/^[`'"]\s*(\w+)/.exec(call.sql)?.[1]?.toUpperCase()] ?? '';
  const table = tableOf(call.sql);
  return `${call.owner}${verb}${call.owner.toLowerCase().includes(table.toLowerCase()) ? '' : table}`;
};
for (const call of calls) {
  let name = nameFor(call);
  const base = name;
  for (let n = 2; used.has(name); n += 1) name = `${base}${n}`;
  used.add(name);
  call.name = name;
}

let service = text;
for (const call of [...calls].sort((a, b) => b.start - a.start)) {
  const callArgs = call.fragments.length ? `[${call.fragments.join(', ')}]${call.args ? `, ${call.args}` : ''}` : call.args;
  service = `${service.slice(0, call.start)}${repoVar}.${call.name}(${callArgs})${service.slice(call.end)}`;
}
const helperName = helper.split('.').pop();
const methodSource = (call) => {
  const lead = call.fragments.length ? 'fragments, ' : '';
  if (mode.startsWith('wrap')) return `  ${call.name}(${lead}...args) {\n    return this.${helperName}(${call.sql}, ...args);\n  }`;
  if (mode === 'query') return `  ${call.name}(${lead}options = {}) {\n    return this.db.query(${call.sql}, options);\n  }`;
  return `  ${call.name}(${lead}replacements = {}) {\n    return this.rows(${call.sql}, replacements);\n  }`;
};
const methods = calls.map(methodSource).join('\n');
const repository = `import { sequelize } from '../config/database.js';
/**
 * SQL of ${serviceFile.split(/[\\/]/).pop()}, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class ${className} {
  constructor(db = sequelize) {
    this.db = db;
  }
  async rows(sql, replacements) {
    return (await this.db.query(sql, { replacements }))[0];
  }
${methods}
}
`;
fs.writeFileSync(repositoryFile, repository.replace(/\n/g, eol));
fs.writeFileSync(serviceFile, service.replace(/\n/g, eol));
console.log(`moved ${calls.length} statements into ${className}`);
