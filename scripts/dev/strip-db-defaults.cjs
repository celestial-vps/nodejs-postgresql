// One-off refactoring helper: services keep `db = sequelize` defaults only to hand the connection to repositories.
// Repositories and the TransactionManager already default to the shared connection, so the service default (and its
// import of config/database.js) can go. A handle is stripped only when every use is `new SomethingRepository(handle)`,
// `new TransactionManager(handle)` or another factory option `{ handle }`.
const fs = require('fs');
const path = require('path');
const report = [];
for (const name of fs.readdirSync('src/services').filter((f) => f.endsWith('.js'))) {
  const file = path.join('src/services', name);
  const original = fs.readFileSync(file, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let s = original.replace(/\r\n/g, '\n');
  const handles = [...new Set([...s.matchAll(/(?<![\w.])(db|database|sequelizeClient)\s*=\s*sequelize\b/g)].map((m) => m[1]))];
  let changed = false;
  for (const handle of handles) {
    const allUses = [...s.matchAll(new RegExp(`(?<![\\w.$])${handle}(?![\\w$])`, 'g'))];
    const safe = allUses.every((m) => {
      const before = s.slice(Math.max(0, m.index - 60), m.index);
      const after = s.slice(m.index + handle.length, m.index + handle.length + 15);
      return /\s*=\s*sequelize/.test(after)
        || /new \w*(Repository|TransactionManager)\($/.test(before)
        || /\{\s*$|,\s*$/.test(before) && /^\s*[,}]/.test(after);
    });
    if (!safe) { report.push(`${name}: kept ${handle} (used directly)`); continue; }
    s = s.replace(new RegExp(`(?<![\\w.])${handle}\\s*=\\s*sequelize\\b`, 'g'), handle);
    changed = true;
  }
  if (!changed) continue;
  if (!/(?<![\w.$])sequelize(?![\w$])/.test(s.replace(/^import[^\n]*\n/gm, ''))) {
    s = s.replace(/^import \{ sequelize \} from '\.\.\/config\/database\.js';\n/m, '');
  }
  fs.writeFileSync(file, s.replace(/\n/g, eol));
  report.push(`${name}: stripped`);
}
console.log(report.join('\n'));
