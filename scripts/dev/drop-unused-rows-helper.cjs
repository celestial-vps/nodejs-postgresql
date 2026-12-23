// Removes the generated `rows(sql, ...)` helper from repositories that no longer call this.rows(...), and drops the
// QueryTypes import when nothing uses it any more.
//   node scripts/dev/drop-unused-rows-helper.cjs src/repositories/a.js ...
const fs = require('node:fs');
for (const file of process.argv.slice(2)) {
  let text = fs.readFileSync(file, 'utf8');
  const crlf = text.includes('\r\n');
  text = text.replace(/\r\n/g, '\n');
  const before = text;
  if (!/this\.rows\(/.test(text)) {
    text = text.replace(/^ {2}async rows\(sql, [^)]*\) \{\n[\s\S]*?^ {2}\}\n/m, '');
  }
  if (!/QueryTypes\./.test(text)) {
    text = text.replace(/^import \{([^}]*)\} from 'sequelize';\n/m, (line, names) => {
      const rest = names.split(',').map((n) => n.trim()).filter((n) => n && n !== 'QueryTypes');
      return rest.length ? `import { ${rest.join(', ')} } from 'sequelize';\n` : '';
    });
  }
  if (text !== before) {
    fs.writeFileSync(file, crlf ? text.replace(/\n/g, '\r\n') : text);
    console.log(`cleaned ${file}`);
  }
}
