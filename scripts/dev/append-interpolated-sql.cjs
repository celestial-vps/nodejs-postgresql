// One-off refactoring helper: moves the remaining interpolated `<handle>.query(...)` calls of a service into its
// existing repository (appending methods). Interpolated parts are passed by the service as `fragments`.
//   node scripts/dev/append-interpolated-sql.cjs <service file> <repository file> <handle> <repo variable> [wrap:n]
// With wrap:n, <handle> is a helper name (e.g. select) that the repository already defines.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const [serviceFile, repositoryFile, handle, repoVar, mode = 'query'] = process.argv.slice(2);
const existing = fs.readFileSync(repositoryFile, 'utf8');
const eol = existing.includes('\r\n') ? '\r\n' : '\n';
const repoText = existing.replace(/\r\n/g, '\n');
const reserved = [...repoText.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1]);
const tmp = path.join(os.tmpdir(), `append-${path.basename(repositoryFile)}`);
fs.writeFileSync(path.join(os.tmpdir(), `${path.basename(serviceFile)}.append.backup`), fs.readFileSync(serviceFile));
const log = execFileSync(process.execPath, ['scripts/dev/extract-sql-to-repository.cjs', serviceFile, tmp, 'Tmp', mode === 'query' ? `${handle}.query` : handle, repoVar, mode], {
  encoding: 'utf8', env: { ...process.env, ALLOW_FRAGMENTS: '1', RESERVED_NAMES: reserved.join(',') }
});
const generated = fs.readFileSync(tmp, 'utf8').replace(/\r\n/g, '\n');
const methods = generated.slice(generated.indexOf('  async rows(sql, replacements) {'), generated.lastIndexOf('}\n'))
  .replace(/^ {2}async rows\(sql, replacements\) \{\n[\s\S]*?\n {2}\}\n/, '');
const merged = `${repoText.slice(0, repoText.lastIndexOf('}\n'))}${methods}}\n`;
fs.writeFileSync(repositoryFile, merged.replace(/\n/g, eol));
execFileSync(process.execPath, ['--check', serviceFile]);
execFileSync(process.execPath, ['--check', repositoryFile]);
console.log(`${path.basename(serviceFile)}: ${log.trim().split('\n').pop()} (appended)`);
