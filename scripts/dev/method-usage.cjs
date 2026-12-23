// Shows how each method of a repository is used by callers in src/ (one line per call site).
//   node scripts/dev/method-usage.cjs src/repositories/foo-repository.js [methodName ...]
const fs = require('node:fs');
const path = require('node:path');
const [file, ...only] = process.argv.slice(2);
const text = fs.readFileSync(file, 'utf8');
const methods = [...text.matchAll(/^ {2}(?:async )?([A-Za-z_$][\w$]*)\((?:params|fragments|replacements|\.\.\.)/gm)].map((m) => m[1])
  .filter((m) => !only.length || only.includes(m));
const files = [];
(function collect(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collect(p); else if (e.name.endsWith('.js') && path.resolve(p) !== path.resolve(file)) files.push(p);
  }
})('src');
for (const m of methods) {
  const uses = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => { if (line.includes(`.${m}(`)) uses.push(`${path.basename(f)}:${i + 1}: ${line.trim().slice(0, 150)}`); });
  }
  console.log(`## ${m}\n${uses.length ? uses.join('\n') : '(no callers)'}`);
}
