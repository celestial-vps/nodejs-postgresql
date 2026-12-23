// Rewrites model instance calls in src/services (record.update(...), record.save(...), ...) to the shared
// RecordRepository (records.update(record, ...)), and adds the import. Crypto objects (createHash/createHmac),
// repositories, transaction managers and collections are left alone.
//   node scripts/dev/route-instance-writes.cjs [--write]
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const METHODS = new Set(['update', 'save', 'destroy', 'reload', 'increment', 'decrement', 'restore']);
const NON_MODEL = /(repository|Repository|transactionManager|transactions|Manager|records|cache|redis|Map|Set|map|set|cipher|Cipher|hash|Hash|hmac|Hmac)$/;
const write = process.argv.includes('--write');
let total = 0;
for (const name of fs.readdirSync('src/services').filter((f) => f.endsWith('.js'))) {
  const file = path.join('src/services', name);
  let text = fs.readFileSync(file, 'utf8');
  const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
  const edits = [];
  walk.simple(ast, {
    CallExpression(node) {
      const callee = node.callee;
      if (callee.type !== 'MemberExpression' || callee.computed || !METHODS.has(callee.property.name)) return;
      const object = callee.object;
      // Only plain identifiers or member chains (order, allocation.lot, this.item); calls such as createHash() are not models.
      if (!['Identifier', 'MemberExpression', 'ThisExpression'].includes(object.type)) return;
      const receiver = text.slice(object.start, object.end);
      if (/\(/.test(receiver) || NON_MODEL.test(receiver.split('.').pop()) || /^[A-Z]/.test(receiver.split('.').pop())) return;
      if (/^(models|db|sequelize|sequelizeClient)\b/.test(receiver)) return;
      const args = node.arguments.map((arg) => text.slice(arg.start, arg.end));
      edits.push({ start: node.start, end: node.end, code: `records.${callee.property.name}(${[receiver, ...args].join(', ')})` });
    }
  });
  if (!edits.length) continue;
  // Nested calls (records.update(a.b.update(...))) do not occur; apply from the end so offsets stay valid.
  edits.sort((a, b) => b.start - a.start);
  for (let i = 1; i < edits.length; i += 1) if (edits[i].end > edits[i - 1].start) throw new Error(`nested instance calls in ${name}; rewrite by hand`);
  for (const edit of edits) text = text.slice(0, edit.start) + edit.code + text.slice(edit.end);
  if (!/from '\.\.\/repositories\/record-repository\.js'/.test(text)) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const imports = [...text.matchAll(/^import [\s\S]*?;\r?$/gm)];
    const last = imports.pop();
    const at = last ? last.index + last[0].replace(/\r$/, '').length : 0;
    text = `${text.slice(0, at)}${eol}import { records } from '../repositories/record-repository.js';${text.slice(at)}`;
  }
  total += edits.length;
  console.log(`${String(edits.length).padStart(4)}  ${name}`);
  if (write) fs.writeFileSync(file, text);
}
console.log(`total ${total}${write ? ' (written)' : ' (dry run)'}`);
