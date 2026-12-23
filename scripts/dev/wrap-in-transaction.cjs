// Wraps one service function in a transaction and passes `transaction` to the repository calls inside it.
//   NODE_PATH=<dir with acorn> node scripts/dev/wrap-in-transaction.cjs <service file> <function name> <manager expression> [helper:index ...]
// The transaction argument goes where the repository method declares its `transaction` parameter (read from the
// repository source); missing earlier arguments are filled with {} (params) or [] (fragments).
// `helper:index` adds the transaction to calls of a local helper at that argument index, e.g. audit:6.
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const [file, fnName, manager, ...helperSpecs] = process.argv.slice(2);
const helpers = new Map(helperSpecs.map((s) => { const [n, i] = s.split(':'); return [n, Number(i)]; }));
const original = fs.readFileSync(file, 'utf8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
let src = original.replace(/\r\n/g, '\n');
const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
// Repository variables -> parameter lists of their methods.
const repoParams = new Map();
for (const imp of ast.body.filter((n) => n.type === 'ImportDeclaration' && n.source.value.startsWith('../repositories/'))) {
  const repoPath = path.join(path.dirname(file), imp.source.value);
  const repoSrc = fs.readFileSync(repoPath, 'utf8').replace(/\r\n/g, '\n');
  const repoAst = acorn.parse(repoSrc, { ecmaVersion: 'latest', sourceType: 'module' });
  for (const spec of imp.specifiers) {
    walk.simple(repoAst, {
      ClassDeclaration(cls) {
        if (cls.id.name !== spec.imported?.name) return;
        const methods = new Map();
        for (const m of cls.body.body) if (m.type === 'MethodDefinition' && m.key.type === 'Identifier') {
          methods.set(m.key.name, m.value.params.map((p) => (p.type === 'AssignmentPattern' ? p.left : p)).map((p) => (p.type === 'Identifier' ? p.name : '?')));
        }
        repoParams.set(spec.local.name, methods);
      }
    });
  }
}
const vars = new Map();
walk.full(ast, (n) => {
  if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init?.type === 'NewExpression' && repoParams.has(n.init.callee.name)) vars.set(n.id.name, repoParams.get(n.init.callee.name));
});
let target = null;
walk.fullAncestor(ast, (n, _s, anc) => {
  if (!['FunctionExpression', 'FunctionDeclaration', 'ArrowFunctionExpression'].includes(n.type) || n.body.type !== 'BlockStatement') return;
  const p = anc[anc.length - 2];
  const name = n.id?.name ?? (p && (p.type === 'Property' || p.type === 'MethodDefinition') ? p.key.name : p?.type === 'VariableDeclarator' ? p.id.name : null);
  if (name !== fnName) return;
  if (target) throw new Error(`${fnName} is defined more than once`);
  target = n;
});
if (!target) throw new Error(`${fnName} not found`);
if (target.params.some((p) => /transaction/.test(src.slice(p.start, p.end)))) throw new Error(`${fnName} already takes a transaction`);
const edits = [];
const skipped = [];
walk.simple(target.body, {
  CallExpression(call) {
    const c = call.callee;
    let index = null;
    if (c.type === 'MemberExpression' && c.object.type === 'Identifier' && vars.has(c.object.name) && c.property.type === 'Identifier') {
      const params = vars.get(c.object.name).get(c.property.name);
      if (!params) return;
      index = params.indexOf('transaction');
      if (index < 0) { skipped.push(`${c.object.name}.${c.property.name}`); return; }
      if (params.includes('options') || params.includes('...args')) { skipped.push(`${c.object.name}.${c.property.name}`); return; }
    } else if (c.type === 'Identifier' && helpers.has(c.name)) index = helpers.get(c.name);
    if (index === null) return;
    if (call.arguments.length > index) { skipped.push(`call with ${call.arguments.length} args`); return; }
    const pad = [];
    for (let k = call.arguments.length; k < index; k += 1) pad.push(k === 0 && false ? '[]' : 'undefined');
    const insertAt = call.end - 1;
    const text = `${call.arguments.length ? ', ' : ''}${[...pad, 'transaction'].join(', ')}`;
    edits.push({ at: insertAt, text });
  }
});
for (const e of edits.sort((a, b) => b.at - a.at)) src = src.slice(0, e.at) + e.text + src.slice(e.at);
// Wrap the (shifted) body: find it again by position of the function start, which is unchanged.
const bodyOpen = src.indexOf('{', target.body.start);
let depth = 0; let close = bodyOpen;
for (let i = bodyOpen; i < src.length; i += 1) {
  const ch = src[i];
  if (ch === '"' || ch === "'" || ch === '`') {
    const q = ch; i += 1;
    while (i < src.length && src[i] !== q) { if (src[i] === '\\') i += 1; else if (q === '`' && src[i] === '$' && src[i + 1] === '{') { let d = 0; for (; i < src.length; i += 1) { if (src[i] === '{') d += 1; if (src[i] === '}') { d -= 1; if (!d) break; } } } i += 1; }
    continue;
  }
  if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
  if (ch === '{') depth += 1;
  if (ch === '}') { depth -= 1; if (depth === 0) { close = i; break; } }
}
const inner = src.slice(bodyOpen + 1, close);
src = `${src.slice(0, bodyOpen + 1)} return ${manager}.run(async (transaction) => {${inner}}); ${src.slice(close)}`;
fs.writeFileSync(file, src.replace(/\n/g, eol));
console.log(`${file}#${fnName}: ${edits.length} calls get the transaction${skipped.length ? `; not changed: ${[...new Set(skipped)].join(', ')}` : ''}`);
