// Restores each file's original line endings after a rewrite, using a snapshot directory as reference.
//   node scripts/dev/keep-eol.cjs <snapshotDir> file1 file2 ...   (files missing from the snapshot keep LF)
const fs = require('node:fs');
const path = require('node:path');
const [snapshot, ...files] = process.argv.slice(2);
for (const file of files) {
  const reference = path.join(snapshot, path.basename(file));
  const crlf = fs.existsSync(reference) && fs.readFileSync(reference, 'utf8').includes('\r\n');
  const text = fs.readFileSync(file, 'utf8').replace(/\r+\n/g, '\n');
  fs.writeFileSync(file, crlf ? text.replace(/\n/g, '\r\n') : text);
}
