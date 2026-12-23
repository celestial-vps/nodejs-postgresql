// One-off refactoring helper: replaces `<handle>.transaction(` in services with the TransactionManager.
//   module-level sequelize        -> transactions.run(            (shared instance)
//   injected handle (db, database) -> transactionManager.run(     created once in the function that receives the handle
// Falls back to `new TransactionManager(handle).run(` when the handle's owner function cannot be found.
const fs = require('fs');
const path = require('path');
const dir = 'src/services';
const HANDLES = ['db', 'database', 'sequelizeClient', 'sequelize'];
function skipLiteral(s, i) {
  const q = s[i]; i += 1;
  while (i < s.length) {
    if (s[i] === '\\') { i += 2; continue; }
    if (q === '`' && s[i] === '$' && s[i + 1] === '{') { i = closeBrace(s, i + 1) + 1; continue; }
    if (s[i] === q) return i + 1;
    i += 1;
  }
  return i;
}
function closeBrace(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') { i = skipLiteral(s, i) - 1; continue; }
    if (c === '/' && s[i + 1] === '/') { i = s.indexOf('\n', i); continue; }
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (depth === 0) return i; }
  }
  return s.length;
}
const report = [];
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const file = path.join(dir, name);
  const original = fs.readFileSync(file, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let s = original.replace(/\r\n/g, '\n');
  let needShared = false; let needClass = false; let touched = 0;
  for (const handle of HANDLES) {
    if (!new RegExp(`(?<![\\w.])${handle}\\.transaction\\(`).test(s)) continue;
    const isModuleSequelize = handle === 'sequelize' && /import \{[^}]*\bsequelize\b[^}]*\} from '\.\.\/config\/database\.js'/.test(s)
      && !/function\s+\w*\s*\([^)]*\bsequelize\b/.test(s) && !/\(\s*\{[^}]*\bsequelize\s*=/.test(s);
    if (isModuleSequelize) {
      touched += (s.match(/(?<![\w.])sequelize\.transaction\(/g) || []).length;
      s = s.replace(/(?<![\w.])sequelize\.transaction\(/g, 'transactions.run(');
      needShared = true;
      continue;
    }
    // Owner functions: function declarations/arrows whose parameter list mentions the handle.
    const owners = [];
    const re = new RegExp(`(?:function\\s+\\w*\\s*\\(([^)]*)\\)|\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)\\s*=>)\\s*\\{`, 'g');
    for (const m of s.matchAll(re)) {
      const params = m[1] ?? m[2] ?? '';
      if (!new RegExp(`(?<![\\w.])${handle}(?![\\w])`).test(params)) continue;
      const open = m.index + m[0].length - 1;
      owners.push({ open, close: closeBrace(s, open) });
    }
    const sites = [...s.matchAll(new RegExp(`(?<![\\w.])${handle}\\.transaction\\(`, 'g'))].map((m) => m.index);
    const owner = owners.length === 1 && sites.every((i) => i > owners[0].open && i < owners[0].close) ? owners[0] : null;
    const manager = handle === 'db' ? 'transactionManager' : `${handle}Transactions`;
    if (owner && !new RegExp(`\\b${manager}\\b`).test(s)) {
      const body = s.slice(owner.open + 1, owner.close).replace(new RegExp(`(?<![\\w.])${handle}\\.transaction\\(`, 'g'), `${manager}.run(`);
      s = `${s.slice(0, owner.open + 1)}\n  const ${manager} = new TransactionManager(${handle});${body}${s.slice(owner.close)}`;
    } else {
      s = s.replace(new RegExp(`(?<![\\w.])${handle}\\.transaction\\(`, 'g'), `new TransactionManager(${handle}).run(`);
      report.push(`${name}: inline manager for ${handle}`);
    }
    touched += sites.length;
    needClass = true;
  }
  if (!touched) continue;
  const specifiers = [needClass && 'TransactionManager', needShared && 'transactions'].filter(Boolean).join(', ');
  const importLine = `import { ${specifiers} } from '../repositories/transaction-manager.js';\n`;
  const last = [...s.matchAll(/^import [^\n]*\n/gm)].pop();
  const at = last ? last.index + last[0].length : 0;
  s = s.slice(0, at) + importLine + s.slice(at);
  fs.writeFileSync(file, s.replace(/\n/g, eol));
  report.push(`${name}: ${touched} transactions`);
}
console.log(report.join('\n'));
