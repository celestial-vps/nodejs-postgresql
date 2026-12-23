// Removes import specifiers that are never referenced as identifiers (strings and comments do not count).
//   NODE_PATH=<dir with acorn> node scripts/dev/drop-unused-imports-ast.cjs <dir> [...]
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
let changed = 0;
for (const dir of process.argv.slice(2)) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const file = path.join(dir, name);
    const original = fs.readFileSync(file, 'utf8');
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const src = original.replace(/\r\n/g, '\n');
    let ast;
    try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }); } catch { continue; }
    const referenced = new Set();
    walk.full(ast, (node, _state, type) => {
      if (node.type === 'Identifier' && type !== 'Pattern') referenced.add(node.name);
    });
    // walk.full also visits declaration identifiers; count only those outside import specifiers.
    const importLocals = new Set();
    for (const imp of ast.body.filter((n) => n.type === 'ImportDeclaration')) for (const spec of imp.specifiers) importLocals.add(spec.local);
    const uses = new Map();
    walk.fullAncestor(ast, (node, _state, ancestors) => {
      if (node.type !== 'Identifier') return;
      const parent = ancestors[ancestors.length - 2];
      if (!parent) return;
      if (['ImportSpecifier', 'ImportDefaultSpecifier', 'ImportNamespaceSpecifier'].includes(parent.type)) return;
      if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
      if (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) return;
      if (parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') { if (parent.key === node && !parent.computed) return; }
      uses.set(node.name, (uses.get(node.name) ?? 0) + 1);
    });
    let out = src;
    const imports = ast.body.filter((n) => n.type === 'ImportDeclaration').reverse();
    for (const imp of imports) {
      if (!imp.specifiers.length) continue;
      const keep = imp.specifiers.filter((spec) => uses.get(spec.local.name));
      if (keep.length === imp.specifiers.length) continue;
      let text = '';
      if (keep.length) {
        const def = keep.find((s) => s.type === 'ImportDefaultSpecifier');
        const ns = keep.find((s) => s.type === 'ImportNamespaceSpecifier');
        const named = keep.filter((s) => s.type === 'ImportSpecifier').map((s) => (s.imported.name === s.local.name ? s.local.name : `${s.imported.name} as ${s.local.name}`));
        const parts = [def && def.local.name, ns && `* as ${ns.local.name}`, named.length && `{ ${named.join(', ')} }`].filter(Boolean);
        text = `import ${parts.join(', ')} from '${imp.source.value}';`;
      }
      let end = imp.end;
      if (!text && out[end] === '\n') end += 1;
      out = out.slice(0, imp.start) + text + out.slice(end);
    }
    if (out !== src) { fs.writeFileSync(file, out.replace(/\n/g, eol)); changed += 1; }
  }
}
console.log(`cleaned ${changed} files`);
