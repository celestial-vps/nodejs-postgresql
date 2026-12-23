// Replaces whole class methods (2-space indented, ending at the next line that is exactly "  }") in a repository,
// and adds named imports. The replacement file holds the new methods, each starting with "  name(" or "  async name(",
// optionally preceded by a /** */ comment; a first line "//imports <from> <Name, Name>" (repeatable) adds imports.
//   node scripts/dev/replace-methods.cjs src/repositories/foo-repository.js new-methods.js
// Methods in the replacement that do not exist in the file are appended before the class's closing brace.
const fs = require('node:fs');
const [file, replacementFile] = process.argv.slice(2);
let text = fs.readFileSync(file, 'utf8');
const crlf = text.includes('\r\n');
text = text.replace(/\r\n/g, '\n');
const replacement = fs.readFileSync(replacementFile, 'utf8').replace(/\r\n/g, '\n');
const imports = [...replacement.matchAll(/^\/\/imports (\S+) (.+)$/gm)].map((m) => ({ from: m[1], names: m[2].split(',').map((s) => s.trim()) }));
const body = replacement.replace(/^\/\/imports .*\n/gm, '');
const blocks = [];
const re = /((?:^  \/\*\*[\s\S]*?\*\/\n)?)^  (?:async )?([A-Za-z_$][\w$]*)\([^\n]*\{\n[\s\S]*?^  \}\n/gm;
let m;
while ((m = re.exec(body))) blocks.push({ name: m[2], code: m[0] });
if (!blocks.length) throw new Error('no methods found in replacement');
for (const { name, code } of blocks) {
  const existing = new RegExp(`((?:^  \\/\\*\\*(?:(?!\\*\\/)[\\s\\S])*?\\*\\/\\n)?)^  (?:async )?${name}\\([^\\n]*\\{\\n[\\s\\S]*?^  \\}\\n`, 'm');
  if (existing.test(text)) text = text.replace(existing, () => code);
  else {
    const end = text.lastIndexOf('\n}');
    text = `${text.slice(0, end + 1)}${code}${text.slice(end + 1)}`;
  }
}
for (const { from, names } of imports) {
  const escaped = from.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const importRe = new RegExp(`^import \\{([^}]*)\\} from '${escaped}';$`, 'm');
  const found = importRe.exec(text);
  if (found) {
    const set = new Set(found[1].split(',').map((s) => s.trim()).filter(Boolean));
    names.forEach((n) => set.add(n));
    text = text.replace(importRe, `import { ${[...set].join(', ')} } from '${from}';`);
  } else {
    const lines = text.split('\n');
    const last = lines.reduce((acc, line, i) => (line.startsWith('import ') ? i : acc), -1);
    lines.splice(last + 1, 0, `import { ${names.join(', ')} } from '${from}';`);
    text = lines.join('\n');
  }
}
fs.writeFileSync(file, crlf ? text.replace(/\n/g, '\r\n') : text);
console.log(`${file}: replaced ${blocks.map((b) => b.name).join(', ')}`);
