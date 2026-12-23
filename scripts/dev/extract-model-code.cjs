// One-off refactoring helper: moves Sequelize model code out of a service into a repository.
//   NODE_PATH=<dir with acorn> node scripts/dev/extract-model-code.cjs [--dry] <service file> [...]
// Extracted, as whole expressions:
//   * model calls: Sale.findAll(...), Sale.create(...), also through injected aliases ({ saleModel = Sale })
//   * expressions using Sequelize helpers (Op, fn, col, literal, where, ...) outside model calls
// Each becomes a repository method whose parameters are the local variables it reads; the service calls
// `<repo>.<method>(<those variables>)`, so evaluation order and values are unchanged. Expressions using `this`,
// `arguments`, `await`/`yield`, or assigning to outer variables are skipped and reported.
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const dry = process.argv.includes('--dry');
const files = process.argv.slice(2).filter((a) => a !== '--dry');
const GLOBALS = new Set(['undefined', 'NaN', 'Infinity', 'Number', 'Math', 'Date', 'JSON', 'Object', 'Array', 'String', 'Boolean',
  'Promise', 'Symbol', 'BigInt', 'console', 'process', 'Buffer', 'Error', 'TypeError', 'RangeError', 'Set', 'Map', 'WeakMap',
  'RegExp', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Intl', 'structuredClone', 'encodeURIComponent', 'decodeURIComponent']);
const pascal = (s) => s.replace(/(^|[-_])([a-z0-9])/g, (_, __, c) => c.toUpperCase());

/** Names declared by a pattern (params, destructuring). */
function patternNames(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case 'Identifier': out.push(node.name); break;
    case 'ObjectPattern': node.properties.forEach((p) => patternNames(p.type === 'RestElement' ? p.argument : p.value, out)); break;
    case 'ArrayPattern': node.elements.forEach((e) => patternNames(e, out)); break;
    case 'AssignmentPattern': patternNames(node.left, out); break;
    case 'RestElement': patternNames(node.argument, out); break;
    default: break;
  }
  return out;
}
/** Free variables read inside `root`; null when the expression cannot be moved safely. */
function analyse(root) {
  const free = new Set();
  let unsafe = null;
  const visit = (node, scope, parent, key) => {
    if (!node || typeof node.type !== 'string') return;
    switch (node.type) {
      case 'ThisExpression': unsafe = 'this'; return;
      case 'AwaitExpression': if (!scope.inFunction) { unsafe = 'await'; return; } break;
      case 'YieldExpression': unsafe = 'yield'; return;
      case 'Identifier':
        if (parent && parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return;
        if (parent && parent.type === 'Property' && key === 'key' && !parent.computed) return;
        if (node.name === 'arguments' && !scope.inFunction) { unsafe = 'arguments'; return; }
        if (!scope.has(node.name)) free.add(node.name);
        return;
      case 'AssignmentExpression':
      case 'UpdateExpression': {
        const target = node.type === 'AssignmentExpression' ? node.left : node.argument;
        const names = target.type === 'Identifier' ? [target.name] : (target.type.endsWith('Pattern') ? patternNames(target) : []);
        if (names.some((n) => !scope.has(n))) { unsafe = 'assigns outer variable'; return; }
        break;
      }
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const inner = new Set(scope.names);
        node.params.forEach((p) => patternNames(p, []).forEach((n) => inner.add(n)));
        if (node.id) inner.add(node.id.name);
        collectDeclarations(node.body, inner);
        const innerScope = { names: inner, has: (n) => inner.has(n), inFunction: true };
        node.params.forEach((p) => visitPatternDefaults(p, innerScope));
        visit(node.body, innerScope, node, 'body');
        return;
      }
      case 'VariableDeclarator':
        visitPatternDefaults(node.id, scope);
        visit(node.init, scope, node, 'init');
        return;
      default: break;
    }
    for (const k of Object.keys(node)) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => visit(c, scope, node, k));
      else if (v && typeof v.type === 'string') visit(v, scope, node, k);
    }
  };
  const visitPatternDefaults = (p, scope) => {
    if (!p) return;
    if (p.type === 'AssignmentPattern') { visit(p.right, scope, p, 'right'); visitPatternDefaults(p.left, scope); }
    else if (p.type === 'ObjectPattern') p.properties.forEach((q) => { if (q.computed) visit(q.key, scope, q, 'key'); visitPatternDefaults(q.type === 'RestElement' ? q.argument : q.value, scope); });
    else if (p.type === 'ArrayPattern') p.elements.forEach((e) => visitPatternDefaults(e, scope));
  };
  const collectDeclarations = (body, set) => {
    walk.simple(body, {
      VariableDeclaration(d) { d.declarations.forEach((x) => patternNames(x.id, []).forEach((n) => set.add(n))); },
      FunctionDeclaration(f) { if (f.id) set.add(f.id.name); },
      CatchClause(c) { patternNames(c.param, []).forEach((n) => set.add(n)); },
      ClassDeclaration(c) { if (c.id) set.add(c.id.name); }
    });
  };
  const top = new Set();
  visit(root, { names: top, has: (n) => top.has(n), inFunction: false }, null, null);
  return unsafe ? { unsafe } : { free: [...free] };
}

/** Names declared by the functions and blocks enclosing a node (not module level), i.e. what shadows imports there. */
function visibleLocals(ancestors) {
  const names = new Set();
  const fromStatements = (statements) => {
    for (const st of statements) {
      const d = st.type === 'ExportNamedDeclaration' ? st.declaration : st;
      if (!d) continue;
      if (d.type === 'VariableDeclaration') d.declarations.forEach((x) => patternNames(x.id, []).forEach((n) => names.add(n)));
      if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) names.add(d.id.name);
    }
  };
  for (const a of ancestors) {
    if (a.type === 'Program') continue;
    if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(a.type)) {
      a.params.forEach((p) => patternNames(p, []).forEach((n) => names.add(n)));
      if (a.type === 'FunctionExpression' && a.id) names.add(a.id.name);
    }
    if (a.type === 'BlockStatement') fromStatements(a.body);
    if (a.type === 'SwitchCase') fromStatements(a.consequent);
    if (['ForStatement', 'ForInStatement', 'ForOfStatement'].includes(a.type)) {
      const init = a.type === 'ForStatement' ? a.init : a.left;
      if (init && init.type === 'VariableDeclaration') init.declarations.forEach((x) => patternNames(x.id, []).forEach((n) => names.add(n)));
    }
    if (a.type === 'CatchClause' && a.param) patternNames(a.param, []).forEach((n) => names.add(n));
  }
  return names;
}
const report = [];
for (const serviceFile of files) {
  const original = fs.readFileSync(serviceFile, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const src = original.replace(/\r\n/g, '\n');
  let ast;
  try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' }); } catch (e) { report.push(`${serviceFile}: parse error ${e.message}`); continue; }
  const imports = ast.body.filter((n) => n.type === 'ImportDeclaration');
  const modelNames = new Set();
  const helperNames = new Set();
  const importOf = new Map();
  for (const imp of imports) {
    for (const spec of imp.specifiers) {
      importOf.set(spec.local.name, { source: imp.source.value, imported: spec.imported ? spec.imported.name : 'default', kind: spec.type });
      if (imp.source.value === '../config/models.js') modelNames.add(spec.local.name);
      if (imp.source.value === 'sequelize') helperNames.add(spec.local.name);
    }
  }
  if (!modelNames.size && !helperNames.size) continue;
  // Injected aliases: `{ saleModel = Sale }` parameters behave like the model they default to.
  const aliases = new Map();
  walk.full(ast, (node) => {
    if (node.type === 'AssignmentPattern' && node.left.type === 'Identifier' && node.right.type === 'Identifier' && modelNames.has(node.right.name)) aliases.set(node.left.name, node.right.name);
  });
  // Model registries: `* as defaultModels`, module consts / parameter defaults made of model identifiers,
  // and parameters defaulting to such a const. Calls look like registry.Model.findAll(...).
  const registries = new Set();
  const namespaceImports = [];
  for (const imp of imports) for (const spec of imp.specifiers) {
    if (imp.source.value === '../config/models.js' && spec.type === 'ImportNamespaceSpecifier') { registries.add(spec.local.name); namespaceImports.push({ name: spec.local.name, node: imp }); }
  }
  const isModelObject = (node) => node && node.type === 'ObjectExpression' && node.properties.length > 0 && node.properties.every((p) =>
    (p.type === 'Property' && p.value.type === 'Identifier' && modelNames.has(p.value.name)) || (p.type === 'SpreadElement' && p.argument.type === 'Identifier' && registries.has(p.argument.name)));
  const registryConsts = [];
  for (const n of ast.body) {
    if (n.type !== 'VariableDeclaration') continue;
    for (const d of n.declarations) if (d.id.type === 'Identifier' && isModelObject(d.init)) { registries.add(d.id.name); registryConsts.push({ name: d.id.name, node: d }); }
  }
  const registryDefaults = [];
  walk.full(ast, (node) => {
    if (node.type !== 'AssignmentPattern' || node.left.type !== 'Identifier') return;
    if (isModelObject(node.right)) { registries.add(node.left.name); registryDefaults.push({ name: node.left.name, node: node.right }); }
    if (node.right.type === 'Identifier' && registries.has(node.right.name)) registries.add(node.left.name);
  });
  // Locals taken from a registry (`const { Sale } = models`) or chosen between models (`cond ? Product : RawMaterial`).
  const localModels = new Set();
  const fromRegistry = (init) => init && ((init.type === 'Identifier' && registries.has(init.name))
    || (init.type === 'ObjectExpression' && init.properties.some((p) => p.type === 'SpreadElement' && p.argument.type === 'Identifier' && registries.has(p.argument.name))));
  let grew = true;
  while (grew) {
    grew = false;
    walk.full(ast, (node) => {
      if (node.type !== 'VariableDeclarator') return;
      if (node.id.type === 'ObjectPattern' && fromRegistry(node.init)) {
        for (const n of patternNames(node.id, [])) if (!localModels.has(n)) { localModels.add(n); grew = true; }
      }
      const isM = (x) => x && ((x.type === 'Identifier' && (modelNames.has(x.name) || aliases.has(x.name) || localModels.has(x.name)))
        || (x.type === 'MemberExpression' && x.object.type === 'Identifier' && registries.has(x.object.name)));
      if (node.id.type === 'Identifier' && node.init && node.init.type === 'ConditionalExpression' && isM(node.init.consequent) && isM(node.init.alternate) && !localModels.has(node.id.name)) {
        localModels.add(node.id.name); grew = true;
      }
    });
  }
  const isModelish = (name) => modelNames.has(name) || aliases.has(name) || localModels.has(name);
  const isModelRef = (x) => x && ((x.type === 'Identifier' && isModelish(x.name)) || (x.type === 'MemberExpression' && !x.computed && x.object.type === 'Identifier' && registries.has(x.object.name)));
  const moduleLocals = new Set();
  for (const n of ast.body) {
    if (n.type === 'VariableDeclaration') n.declarations.forEach((d) => patternNames(d.id, []).forEach((x) => moduleLocals.add(x)));
    if (n.type === 'FunctionDeclaration' && n.id) moduleLocals.add(n.id.name);
    if ((n.type === 'ExportNamedDeclaration') && n.declaration) {
      const d = n.declaration;
      if (d.type === 'VariableDeclaration') d.declarations.forEach((x) => patternNames(x.id, []).forEach((y) => moduleLocals.add(y)));
      if (d.type === 'FunctionDeclaration' && d.id) moduleLocals.add(d.id.name);
    }
  }
  // Candidate roots: model calls, and outermost expressions that use Sequelize helpers.
  const candidates = [];
  walk.ancestor(ast, {
    MemberExpression(node, _state, ancestors) {
      if (!isModelRef(node) || node.object.type !== 'Identifier') return;
      const parent = ancestors[ancestors.length - 2];
      if (!(parent && parent.type === 'Property' && parent.value === node && !parent.computed && parent.key.type === 'Identifier' && parent.key.name === 'model')) return;
      let i = ancestors.length - 2;
      while (i > 0 && ['ObjectExpression', 'Property', 'ArrayExpression', 'SpreadElement'].includes(ancestors[i - 1].type)) i -= 1;
      let root = ancestors[i];
      if (root.type === 'Property' || root.type === 'SpreadElement') root = ancestors[i + 1];
      candidates.push({ node: root, ancestors: ancestors.slice(0, i + 1) });
    },
    CallExpression(node, _state, ancestors) {
      const callee = node.callee;
      if (callee.type === 'MemberExpression' && isModelRef(callee.object)) candidates.push({ node, ancestors: [...ancestors] });
    },
    Identifier(node, _state, ancestors) {
      const parent = ancestors[ancestors.length - 2];
      const includeSpec = isModelish(node.name) && !localModels.has(node.name) && parent && parent.type === 'Property' && !parent.computed && parent.value === node
        && ((parent.key.type === 'Identifier' && parent.key.name === 'model') || (parent.key.type === 'Literal' && parent.key.value === 'model'));
      if (!helperNames.has(node.name) && !includeSpec) return;
      if (parent && parent.type === 'ImportSpecifier') return;
      // Climb to the outermost pure expression around the helper use.
      let i = ancestors.length - 1;
      while (i > 0) {
        const p = ancestors[i - 1];
        const okParent = ['MemberExpression', 'CallExpression', 'ObjectExpression', 'Property', 'ArrayExpression', 'SpreadElement',
          'ConditionalExpression', 'LogicalExpression', 'BinaryExpression', 'TemplateLiteral', 'NewExpression', 'UnaryExpression'].includes(p.type);
        if (!okParent) break;
        if (p.type === 'Property' && p.shorthand) break;
        if ((p.type === 'CallExpression' || p.type === 'NewExpression') && p.callee !== ancestors[i]) {
          const c = p.callee;
          const dbCall = (c.type === 'Identifier' && helperNames.has(c.name))
            || (c.type === 'MemberExpression' && c.object.type === 'Identifier' && (isModelish(c.object.name) || helperNames.has(c.object.name)));
          if (!dbCall) break;
        }
        i -= 1;
      }
      let root = ancestors[i];
      if (root.type === 'Property' || root.type === 'SpreadElement') root = ancestors[i + 1];
      if (root === node && ancestors[i - 1]?.type === 'MemberExpression') return;
      candidates.push({ node: root, ancestors: ancestors.slice(0, i + 1) });
    }
  });
  // Keep outermost only.
  const uniq = [...new Map(candidates.map((c) => [`${c.node.start}:${c.node.end}`, c])).values()];
  const roots = uniq.filter((c) => !uniq.some((o) => o !== c && o.node.start <= c.node.start && o.node.end >= c.node.end && (o.node.start !== c.node.start || o.node.end !== c.node.end)));
  const base = path.basename(serviceFile).replace(/(-service)?\.js$/, '');
  const className = `${pascal(base)}DataRepository`;
  const repoFile = `src/repositories/${base}-data-repository.js`;
  const repoVar = 'dataRepository';
  if (fs.existsSync(repoFile) && !dry) { report.push(`${serviceFile}: ${repoFile} exists, skipped`); continue; }
  if (/\bdataRepository\b/.test(src)) { report.push(`${serviceFile}: dataRepository name taken, skipped`); continue; }
  const methods = [];
  const used = new Set();
  const edits = [];
  const repoImports = new Map();
  let skipped = 0;
  for (const { node, ancestors } of roots.sort((a, b) => a.node.start - b.node.start)) {
    // Only move code that sits inside a function or a module-level initializer, never declaration patterns.
    if (ancestors.some((a) => a.type === 'AssignmentPattern' && a.right === node)) continue;
    const result = analyse(node);
    if (result.unsafe) { skipped += 1; report.push(`${serviceFile}: skipped (${result.unsafe}) at line ${src.slice(0, node.start).split('\n').length}`); continue; }
    const params = [];
    const shadowing = visibleLocals(ancestors);
    for (const name of result.free) {
      if (GLOBALS.has(name) && !shadowing.has(name)) continue;
      const imp = importOf.get(name);
      if (imp && !moduleLocals.has(name) && !shadowing.has(name)) {
        let source = imp.source;
        if (source.startsWith('./')) source = `../${path.basename(path.dirname(serviceFile))}/${source.slice(2)}`;
        if (!repoImports.has(source)) repoImports.set(source, new Map());
        repoImports.get(source).set(name, imp);
        continue;
      }
      params.push(name);
    }
    const owner = [...ancestors].reverse().find((a) => ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(a.type));
    let ownerName = 'module';
    const ownerIndex = ancestors.indexOf(owner);
    if (owner) {
      if (owner.id) ownerName = owner.id.name;
      const p = ancestors[ownerIndex - 1];
      if (p && p.type === 'Property' && p.key.type === 'Identifier') ownerName = p.key.name;
      if (p && p.type === 'VariableDeclarator' && p.id.type === 'Identifier') ownerName = p.id.name;
      if (p && p.type === 'MethodDefinition') ownerName = p.key.name;
    }
    let what = 'condition';
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && isModelRef(node.callee.object)) {
      const obj = node.callee.object;
      const model = obj.type === 'MemberExpression' ? obj.property.name : (aliases.get(obj.name) ?? obj.name);
      what = `${model}${pascal(node.callee.property.name || 'call')}`;
    }
    let name = `${ownerName}${what[0].toUpperCase()}${what.slice(1)}`;
    const baseName = name;
    for (let n = 2; used.has(name); n += 1) name = `${baseName}${n}`;
    used.add(name);
    methods.push(`  ${name}(${params.join(', ')}) {\n    return ${src.slice(node.start, node.end)};\n  }`);
    edits.push({ start: node.start, end: node.end, text: `${repoVar}.${name}(${params.join(', ')})` });
  }
  if (!edits.length && !registryConsts.length && !registryDefaults.length && !namespaceImports.length) { report.push(`${serviceFile}: nothing extractable (${skipped} skipped)`); continue; }
  // Registry definitions move to the repository as static properties.
  const statics = [];
  const registryEdits = [];
  for (const r of registryConsts) {
    statics.push(`  static ${r.name} = ${src.slice(r.node.init.start, r.node.init.end)};`);
    registryEdits.push({ start: r.node.init.start, end: r.node.init.end, text: `${className}.${r.name}` });
  }
  registryDefaults.forEach((r, index) => {
    const prop = `${r.name}Defaults${index ? index + 1 : ''}`;
    statics.push(`  static ${prop} = ${src.slice(r.node.start, r.node.end)};`);
    registryEdits.push({ start: r.node.start, end: r.node.end, text: `${className}.${prop}` });
  });
  for (const r of [...registryConsts.map((x) => x.node.init), ...registryDefaults.map((x) => x.node)]) {
    for (const p of r.properties) {
      const id = p.type === 'Property' ? p.value : p.argument;
      const imp = importOf.get(id.name);
      if (!imp) continue;
      if (!repoImports.has(imp.source)) repoImports.set(imp.source, new Map());
      repoImports.get(imp.source).set(id.name, imp);
    }
  }
  for (const ns of namespaceImports) {
    if (!repoImports.has('../config/models.js')) repoImports.set('../config/models.js', new Map());
    repoImports.get('../config/models.js').set(ns.name, { imported: ns.name, kind: 'ImportNamespaceSpecifier' });
    statics.push(`  static ${ns.name} = ${ns.name};`);
  }
  const allEdits = [...edits, ...registryEdits].sort((a, b) => b.start - a.start);
  for (let k = 1; k < allEdits.length; k += 1) if (allEdits[k].end > allEdits[k - 1].start) throw new Error(`${serviceFile}: overlapping edits`);
  let service = src;
  for (const e of allEdits) service = service.slice(0, e.start) + e.text + service.slice(e.end);
  for (const ns of namespaceImports) {
    const importText = src.slice(ns.node.start, ns.node.end);
    service = service.replace(importText, '');
    service = service.replace(new RegExp(`(?<![\\w.$])${ns.name}(?![\\w$])`, 'g'), `${className}.${ns.name}`);
  }
  // Default values of injected model aliases point at the repository's model registry.
  const registry = new Set();
  for (const [alias, model] of aliases) {
    const re = new RegExp(`(?<![\\w.$])${alias}\\s*=\\s*${model}(?![\\w$])`, 'g');
    if (re.test(service)) { service = service.replace(re, `${alias} = ${className}.models.${model}`); registry.add(model); }
  }
  for (const m of registry) {
    if (!repoImports.has('../config/models.js')) repoImports.set('../config/models.js', new Map());
    repoImports.get('../config/models.js').set(m, { imported: m, kind: 'ImportSpecifier' });
  }
  const lastImport = [...service.matchAll(/^import [\s\S]*?from '[^']+';\n/gm)].pop();
  const at = lastImport ? lastImport.index + lastImport[0].length : 0;
  service = `${service.slice(0, at)}import { ${className} } from '../repositories/${path.basename(repoFile, '.js')}.js';\n${service.slice(at)}`;
  const firstCode = service.indexOf('\n', service.indexOf(`from '../repositories/${path.basename(repoFile, '.js')}.js';`)) + 1;
  service = `${service.slice(0, firstCode)}const ${repoVar} = new ${className}();\n${service.slice(firstCode)}`;
  const importLines = [...repoImports].map(([source, specs]) => {
    const def = [...specs].filter(([, i]) => i.kind === 'ImportDefaultSpecifier').map(([n]) => n);
    const ns = [...specs].filter(([, i]) => i.kind === 'ImportNamespaceSpecifier').map(([n]) => n);
    const named = [...specs].filter(([, i]) => i.kind === 'ImportSpecifier').map(([n, i]) => (i.imported === n ? n : `${i.imported} as ${n}`));
    const lines = [];
    if (ns.length) lines.push(`import * as ${ns[0]} from '${source}';`);
    if (def.length || named.length) lines.push(`import ${[def[0], named.length ? `{ ${named.join(', ')} }` : null].filter(Boolean).join(', ')} from '${source}';`);
    return lines.join('\n');
  }).join('\n');
  const registryLine = registry.size ? `  /** Default models, used by the service when no test double is injected. */\n  static models = { ${[...registry].join(', ')} };\n` : '';
  const repo = `${importLines}
/**
 * Sequelize model code of ${path.basename(serviceFile)}, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ${className} {
${registryLine}${statics.length ? statics.join('\n') + '\n' : ''}${methods.join('\n')}
}
`;
  if (!dry) {
    fs.writeFileSync(repoFile, repo.replace(/\n/g, eol));
    fs.writeFileSync(serviceFile, service.replace(/\n/g, eol));
  }
  report.push(`${serviceFile}: moved ${edits.length} expressions into ${className}${skipped ? `, ${skipped} skipped` : ''}`);
}
console.log(report.join('\n'));
