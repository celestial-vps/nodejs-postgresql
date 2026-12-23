// Reports service functions that write to two or more tables without wrapping the writes in one transaction.
//   NODE_PATH=<dir with acorn> node scripts/dev/find-untransacted-writes.cjs [--json]
// A repository method "writes" when its body has INSERT/UPDATE/DELETE SQL or a Sequelize write call; the tables are read
// from the SQL or the model name. A call is "in a transaction" when it sits inside a <x>.run(...) / <x>.transaction(...)
// callback, or when it passes a variable named `transaction` (the caller already owns one).
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const WRITE_CALL = /\b(\w+)\.(create|bulkCreate|update|destroy|upsert|findOrCreate|increment|decrement|restore)\(/g;
const SQL_WRITE = /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([a-z_][a-z0-9_]*)"?/gi;

// 1. Write targets per repository class method.
const repoWrites = new Map();
for (const file of fs.readdirSync('src/repositories').filter((f) => f.endsWith('.js'))) {
  const src = fs.readFileSync(path.join('src/repositories', file), 'utf8');
  let ast;
  try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }); } catch { continue; }
  walk.simple(ast, {
    ClassDeclaration(cls) {
      const methods = new Map();
      for (const m of cls.body.body) {
        if (m.type !== 'MethodDefinition' || m.key.type !== 'Identifier') continue;
        const body = src.slice(m.start, m.end);
        const tables = new Set();
        for (const w of body.matchAll(SQL_WRITE)) if (!/^(SET|ON)$/i.test(w[1])) tables.add(w[1].toLowerCase());
        for (const w of body.matchAll(WRITE_CALL)) if (/^[A-Z]|models|Model$/.test(w[1]) || w[1] === 'record' || w[1] === 'row') tables.add(w[1] === 'this' ? 'self' : w[1]);
        methods.set(m.key.name, { tables, calls: [...body.matchAll(/this\.(\w+)\(/g)].map((x) => x[1]) });
      }
      // Methods calling other methods of the same class inherit their writes.
      for (let pass = 0; pass < 3; pass += 1) for (const info of methods.values()) for (const c of info.calls) for (const t of methods.get(c)?.tables ?? []) info.tables.add(t);
      repoWrites.set(cls.id.name, new Map([...methods].map(([k, v]) => [k, v.tables])));
    }
  });
}

// 2. Service functions.
const findings = [];
const fnName = (fn, parent) => fn.id?.name
  ?? ((parent?.type === 'Property' || parent?.type === 'MethodDefinition') && parent.key.type === 'Identifier' ? parent.key.name : null)
  ?? (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? parent.id.name : null);
for (const file of fs.readdirSync('src/services').filter((f) => f.endsWith('.js'))) {
  const src = fs.readFileSync(path.join('src/services', file), 'utf8');
  let ast;
  try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }); } catch { continue; }
  // Variable -> repository class, from `const x = new SomeRepository(...)` or `x = new SomeRepository()` defaults.
  const varClass = new Map();
  walk.full(ast, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init?.type === 'NewExpression' && n.init.callee.type === 'Identifier') varClass.set(n.id.name, n.init.callee.name);
    if (n.type === 'AssignmentPattern' && n.left.type === 'Identifier' && n.right.type === 'NewExpression' && n.right.callee.type === 'Identifier') varClass.set(n.left.name, n.right.callee.name);
  });
  const perFunction = new Map();
  walk.ancestor(ast, {
    CallExpression(call, _s, ancestors) {
      const c = call.callee;
      if (c.type !== 'MemberExpression' || c.property.type !== 'Identifier') return;
      let tables = null;
      if (c.object.type === 'Identifier' && varClass.has(c.object.name)) tables = repoWrites.get(varClass.get(c.object.name))?.get(c.property.name);
      else if (['update', 'save', 'destroy', 'increment', 'decrement'].includes(c.property.name) && c.object.type === 'Identifier' && !/Repository|repository|Service|service|hash|hmac|cipher/i.test(c.object.name)) tables = new Set([`record:${c.object.name}`]);
      if (!tables || !tables.size) return;
      let inTx = call.arguments.some((a) => a.type === 'Identifier' && a.name === 'transaction')
        || call.arguments.some((a) => a.type === 'ObjectExpression' && a.properties.some((p) => p.type === 'Property' && p.key.name === 'transaction'));
      let owner = null;
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const a = ancestors[i];
        if (!['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(a.type)) continue;
        const parent = ancestors[i - 1];
        if (parent?.type === 'CallExpression' && parent.callee.type === 'MemberExpression' && ['run', 'transaction'].includes(parent.callee.property.name)) inTx = true;
        const name = fnName(a, parent);
        if (name && !owner) owner = `${name}@${src.slice(0, a.start).split('\n').length}`;
      }
      if (!owner) return;
      if (!perFunction.has(owner)) perFunction.set(owner, { outside: new Set(), calls: 0 });
      const entry = perFunction.get(owner);
      if (!inTx) { tables.forEach((t) => entry.outside.add(t)); entry.calls += 1; }
    }
  });
  for (const [owner, { outside, calls }] of perFunction) {
    if (outside.size >= 2) findings.push({ file, owner, tables: [...outside], calls });
  }
}
if (process.argv.includes('--json')) console.log(JSON.stringify(findings, null, 1));
else {
  for (const f of findings) console.log(`${f.file} ${f.owner}: ${f.calls} writes outside a transaction -> ${f.tables.join(', ')}`);
  console.log(`TOTAL ${findings.length} functions`);
}
