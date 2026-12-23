// One-off refactoring helper: runs extract-sql-to-repository.cjs over many services and wires the repository in.
//   node scripts/dev/batch-extract-sql.cjs <service file>[#factoryName] [...]
// `#factoryName` names the function whose `db` parameter the repository should use.
// A file is skipped (and reported) when the database handle cannot be located unambiguously.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const pascal = (kebab) => kebab.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
const results = [];
for (const argument of process.argv.slice(2)) {
  const [serviceFile, factoryName] = argument.split('#');
  const original = fs.readFileSync(serviceFile, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const text = original.replace(/\r\n/g, '\n');
  const counts = {};
  for (const m of text.matchAll(/\b(db|sequelize|database)\.query\(/g)) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
  const handles = Object.keys(counts);
  if (handles.length !== 1) { results.push([serviceFile, 'skip: handles ' + JSON.stringify(counts)]); continue; }
  const handle = handles[0];
  const base = path.basename(serviceFile).replace(/(-service|-cron)?\.js$/, '');
  let repoName = `${base}-repository`;
  let className = `${pascal(base)}Repository`;
  if (fs.existsSync(`src/repositories/${repoName}.js`)) { repoName = `${base}-sql-repository`; className = `${pascal(base)}SqlRepository`; }
  const repoVar = /\b(const|let|var)\s+sqlRepository\b/.test(text) ? null : 'sqlRepository';
  if (!repoVar) { results.push([serviceFile, 'skip: sqlRepository name taken']); continue; }

  let wiring;
  if (factoryName) {
    const at = text.indexOf(`function ${factoryName}(`);
    if (at < 0) { results.push([serviceFile, 'skip: factory not found']); continue; }
    let depth = 0; let i = text.indexOf('(', at);
    for (; i < text.length; i += 1) { if (text[i] === '(') depth += 1; if (text[i] === ')') { depth -= 1; if (depth === 0) break; } }
    const bodyStart = text.indexOf('{', i) + 1;
    const lineEnd = text.indexOf('\n', bodyStart) + 1;
    wiring = { kind: 'factory', header: text.slice(at, lineEnd) };
  } else if (handle === 'sequelize') {
    wiring = { kind: 'module' };
  } else {
    const factories = [...text.matchAll(new RegExp(`\\n(export\\s+)?(async\\s+)?function\\s+\\w+\\s*\\(([^)]*\\b${handle}\\b[^)]*)\\)\\s*\\{\\n`, 'g'))];
    const otherParams = [...text.matchAll(new RegExp(`\\(([^()]*\\b${handle}\\b[^()]*)\\)\\s*=>`, 'g'))];
    const assignments = [...text.matchAll(new RegExp(`\\b(const|let)\\s+${handle}\\s*=`, 'g'))];
    if (factories.length === 1 && !otherParams.length && !assignments.length) wiring = { kind: 'factory', match: factories[0] };
    else if (!factories.length && !otherParams.length && assignments.length === 1 && /^\n?const\s/.test(text.slice(assignments[0].index - 1))) wiring = { kind: 'module' };
    else { results.push([serviceFile, `skip: ${factories.length} factories, ${otherParams.length} arrow params, ${assignments.length} assignments of ${handle}`]); continue; }
  }

  const backup = path.join(require('os').tmpdir(), `${path.basename(serviceFile)}.backup`);
  fs.writeFileSync(backup, original);
  const repoFile = `src/repositories/${repoName}.js`;
  const log = execFileSync(process.execPath, ['scripts/dev/extract-sql-to-repository.cjs', serviceFile, repoFile, className, `${handle}.query`, repoVar, 'query'], { encoding: 'utf8' });
  let service = fs.readFileSync(serviceFile, 'utf8').replace(/\r\n/g, '\n');
  const importLine = `import { ${className} } from '../repositories/${repoName}.js';\n`;
  const lastImport = [...service.matchAll(/^import [^\n]*\n/gm)].pop();
  service = service.slice(0, lastImport.index + lastImport[0].length) + importLine + service.slice(lastImport.index + lastImport[0].length);
  if (wiring.kind === 'module') {
    const afterImports = [...service.matchAll(/^import [^\n]*\n/gm)].pop();
    const at = afterImports.index + afterImports[0].length;
    const assignment = handle === 'sequelize' ? null : new RegExp(`\\nconst\\s+${handle}\\s*=[^\\n]*\\n`).exec(service);
    const insertAt = assignment ? assignment.index + assignment[0].length : at;
    service = `${service.slice(0, insertAt)}const ${repoVar} = new ${className}(${handle === 'sequelize' ? '' : handle});\n${service.slice(insertAt)}`;
  } else {
    const header = wiring.header ?? wiring.match[0];
    const at = service.indexOf(header) + header.length;
    service = `${service.slice(0, at)}  const ${repoVar} = new ${className}(${handle});\n${service.slice(at)}`;
  }
  fs.writeFileSync(serviceFile, service.replace(/\n/g, eol));
  try {
    execFileSync(process.execPath, ['--check', serviceFile]);
    execFileSync(process.execPath, ['--check', repoFile]);
  } catch (error) {
    fs.writeFileSync(serviceFile, original);
    fs.rmSync(repoFile, { force: true });
    results.push([serviceFile, 'reverted: syntax check failed']);
    continue;
  }
  const left = (service.match(new RegExp(`\\b${handle}\\.query\\(`, 'g')) || []).length;
  const repoText = fs.readFileSync(repoFile, 'utf8');
  if (/QueryTypes\./.test(repoText) && !/import \{[^}]*QueryTypes/.test(repoText)) {
    fs.writeFileSync(repoFile, repoText.replace("import { sequelize } from '../config/database.js';", "import { QueryTypes } from 'sequelize';\nimport { sequelize } from '../config/database.js';"));
  }
  results.push([serviceFile, `${log.trim().split('\n').pop()}; left in service: ${left}; repo ${repoFile}`]);
}
for (const [file, outcome] of results) console.log(`${path.basename(file)}: ${outcome}`);
