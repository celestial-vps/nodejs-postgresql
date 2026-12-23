// Appends association lines to src/config/models.js (CRLF, under one marked section), skipping lines already present.
//   node scripts/dev/add-associations.cjs "A.belongsTo(B, { foreignKey: 'bId', as: 'b' });" ...
const fs = require('node:fs');
const file = 'src/config/models.js';
const marker = '// Associations used by repositories whose raw SQL joins were rewritten as model includes.';
let text = fs.readFileSync(file, 'utf8');
const lines = process.argv.slice(2).filter((line) => !text.includes(line));
if (!text.includes(marker)) text = `${text.replace(/\s*$/, '')}\r\n\r\n${marker}\r\n`;
if (lines.length) text = `${text.replace(/\s*$/, '')}\r\n${lines.join('\r\n')}\r\n`;
fs.writeFileSync(file, text);
console.log(`added ${lines.length} association(s)`);
