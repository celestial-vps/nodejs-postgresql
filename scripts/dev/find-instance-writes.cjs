// Lists Sequelize instance calls (record.update/save/destroy/reload/increment/decrement/restore/set*) in src/services.
//   node scripts/dev/find-instance-writes.cjs [--json]
// Uses the AST: a call `x.method(...)` counts when `method` is an instance write/read method and `x` is not a
// repository, transaction manager, Map/Set, array, Date, crypto hash or similar non-model receiver.
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const METHODS = new Set(['update', 'save', 'destroy', 'reload', 'increment', 'decrement', 'restore', 'set', 'changed', 'previous']);
const ONLY_DB = new Set(['update', 'save', 'destroy', 'reload', 'increment', 'decrement', 'restore']);
const NON_MODEL = /repository|Repository|transactionManager|transactions|Manager$|hash|hmac|cipher|decipher|map$|Map$|set$|Set$|cache|redis|signal|params|searchParams|headers|^Date$|^Object$|^JSON$|^Math$|^Promise$|^console$|^fs$|^url$|^URL$/;
const files = fs.readdirSync('src/services').filter((f) => f.endsWith('.js')).map((f) => path.join('src/services', f));
const hits = [];
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  walk.simple(ast, {
    CallExpression(node) {
      const callee = node.callee;
      if (callee.type !== 'MemberExpression' || callee.computed) return;
      const method = callee.property.name;
      if (!ONLY_DB.has(method)) return;
      const receiver = text.slice(callee.object.start, callee.object.end);
      if (NON_MODEL.test(receiver.split('.').pop()) || /^(this\.)?(models|db|sequelize)\./.test(receiver) || /^[A-Z]\w+$/.test(receiver)) return;
      // Model statics on injected models (models.X.update) are excluded above; instance calls remain.
      hits.push({ file: path.basename(file), line: node.loc.start.line, receiver, method, args: node.arguments.length, code: text.slice(node.start, Math.min(node.end, node.start + 140)).replace(/\s+/g, ' ') });
    }
  });
}
if (process.argv.includes('--json')) console.log(JSON.stringify(hits, null, 1));
else {
  console.log(`total ${hits.length}`);
  const byMethod = {};
  for (const h of hits) byMethod[h.method] = (byMethod[h.method] ?? 0) + 1;
  console.log(byMethod);
  const byFile = {};
  for (const h of hits) byFile[h.file] = (byFile[h.file] ?? 0) + 1;
  console.log(Object.entries(byFile).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${String(n).padStart(4)}  ${f}`).join('\n'));
}
