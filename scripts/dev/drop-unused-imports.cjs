// Removes named imports that a file no longer uses, and the whole import line when nothing is left.
//   node scripts/dev/drop-unused-imports.cjs <dir> [...]
const fs = require('fs');
const path = require('path');
let changed = 0;
for (const dir of process.argv.slice(2)) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const file = path.join(dir, name);
    const original = fs.readFileSync(file, 'utf8');
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    let text = original.replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const kept = [];
    for (const line of lines) {
      const m = /^import \{([^}]*)\} from '([^']+)';$/.exec(line);
      if (!m) { kept.push(line); continue; }
      const body = text.replace(line, '');
      const specifiers = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      const used = specifiers.filter((spec) => {
        const local = spec.split(/\s+as\s+/).pop();
        return new RegExp(`(?<![\\w$])(?<![^.]\\.)${local.replace('$', '\\$')}(?![\\w$])`).test(body);
      });
      if (used.length === specifiers.length) kept.push(line);
      else if (used.length) kept.push(`import { ${used.join(', ')} } from '${m[2]}';`);
    }
    const next = kept.join('\n');
    if (next !== text) { fs.writeFileSync(file, next.replace(/\n/g, eol)); changed += 1; }
  }
}
console.log(`cleaned ${changed} files`);
