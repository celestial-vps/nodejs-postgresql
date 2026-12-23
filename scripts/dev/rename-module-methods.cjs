// One-off refactoring helper: generated repository methods named `module<Model><Call>` (their call sat in an anonymous
// callback) are renamed after the nearest named function that encloses the call in the caller.
//   NODE_PATH=<dir with acorn> node scripts/dev/rename-module-methods.cjs <caller dir> [...]
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const report = [];
const nameOf = (fn, parent) => {
  if (fn.id) return fn.id.name;
  if (!parent) return null;
  if ((parent.type === 'Property' || parent.type === 'MethodDefinition') && parent.key.type === 'Identifier') return parent.key.name;
  if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') return parent.id.name;
  if (parent.type === 'AssignmentExpression' && parent.left.type === 'MemberExpression' && parent.left.property.type === 'Identifier') return parent.left.property.name;
  return null;
};
for (const dir of process.argv.slice(2)) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const file = path.join(dir, name);
    const original = fs.readFileSync(file, 'utf8');
    if (!/dataRepository\.module\w+\(/.test(original)) continue;
    const imp = /import \{ (\w+) \} from '\.\.\/repositories\/([\w-]+)\.js';\nconst dataRepository = new \1\(\);/.exec(original.replace(/\r\n/g, '\n'));
    if (!imp) { report.push(`${file}: repository not found`); continue; }
    const repoFile = `src/repositories/${imp[2]}.js`;
    const repoOriginal = fs.readFileSync(repoFile, 'utf8');
    let repo = repoOriginal.replace(/\r\n/g, '\n');
    let src = original.replace(/\r\n/g, '\n');
    const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
    const taken = new Set([...repo.matchAll(/^ {2}(?:static )?(\w+)[ (=]/gm)].map((m) => m[1]));
    const renames = new Map();
    walk.ancestor(ast, {
      MemberExpression(node, _s, ancestors) {
        if (node.object.type !== 'Identifier' || node.object.name !== 'dataRepository' || node.property.type !== 'Identifier') return;
        const method = node.property.name;
        if (!method.startsWith('module') || renames.has(method)) return;
        let owner = null;
        for (let i = ancestors.length - 1; i >= 0 && !owner; i -= 1) {
          const a = ancestors[i];
          if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(a.type)) owner = nameOf(a, ancestors[i - 1]);
        }
        if (!owner) return;
        const rest = method.slice('module'.length);
        let next = `${owner}${rest}`;
        const base = next.replace(/\d+$/, '');
        for (let n = 2; taken.has(next); n += 1) next = `${base}${n}`;
        taken.add(next);
        renames.set(method, next);
      }
    });
    for (const [from, to] of renames) {
      const def = new RegExp(`^( {2})${from}\\(`, 'm');
      if (!def.test(repo)) continue;
      repo = repo.replace(def, `$1${to}(`);
      src = src.replace(new RegExp(`\\bdataRepository\\.${from}\\(`, 'g'), `dataRepository.${to}(`);
    }
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const repoEol = repoOriginal.includes('\r\n') ? '\r\n' : '\n';
    fs.writeFileSync(file, src.replace(/\n/g, eol));
    fs.writeFileSync(repoFile, repo.replace(/\n/g, repoEol));
    report.push(`${file}: renamed ${renames.size}`);
  }
}
console.log(report.join('\n'));
