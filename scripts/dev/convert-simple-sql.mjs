// Rewrites simple single-table SQL statements in repository methods into Sequelize model calls.
//   node scripts/dev/convert-simple-sql.mjs [--write] [--report] file1.js file2.js ...
// Only methods shaped like the generated ones are touched:
//   name(params = {}, transaction = undefined) { return this.db.query(`SQL`, { replacements: params, type?, plain?, transaction }); }
//   name(replacements = {}, transaction = undefined) { return this.rows(`SQL`, replacements, transaction); }
//   name(...args) { return this.rows(`SQL`, ...args); }              (signature becomes (params = {}, transaction = undefined))
// this.rows(...) resolves to the statement's rows, so it is treated like QueryTypes.SELECT.
// Parameters may carry a cast (:x::jsonb, CAST(:x AS date)); JSON casts parse text values, other casts are dropped
// because the model attribute type already converts the value. SELECT * is expanded to every column, aliased to
// its own name, only when the model maps every column of the table (see dump-table-columns.cjs).
// Supported SQL (anything else is left as SQL and listed in the report):
//   SELECT cols FROM t [a] [WHERE conj] [ORDER BY ...] [LIMIT x] [OFFSET y] [FOR UPDATE]
//   UPDATE t SET col = v, ... WHERE conj [RETURNING cols]
//   INSERT INTO t (cols) VALUES (vs) [RETURNING cols]
//   DELETE FROM t WHERE conj
// where conj is `cond AND cond ...` with cond one of: col <op> v, col IS [NOT] NULL, col [NOT] IN (v, ...),
// and v is :param, a string/number/boolean literal, NULL (assignments only) or now().
// Statements whose raw result ([rows, metadata]) is consumed by a caller are skipped, because model calls
// return a different shape; every caller in src/ is checked.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const acorn = require('acorn');
const walk = require('acorn-walk');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
const argv = process.argv.slice(2);
const write = argv.includes('--write');
// --preserve-shape: instead of checking callers in src/, wrap writes so they resolve to exactly what the SQL
// statement resolved to ([] for SELECT-typed or this.rows/this.select calls, [[], { rowCount }] for untyped ones).
const preserveShape = argv.includes('--preserve-shape');
const files = argv.filter((a) => !a.startsWith('--'));

const models = await import(`file://${path.join(root, 'src/config/models.js').replace(/\\/g, '/')}`);
const byTable = new Map();
for (const [exportName, model] of Object.entries(models)) {
  if (!model || typeof model.getTableName !== 'function') continue;
  const table = model.getTableName();
  const name = typeof table === 'string' ? table : table.tableName;
  const fieldToAttr = new Map();
  for (const [attr, def] of Object.entries(model.rawAttributes)) fieldToAttr.set(def.field ?? attr, attr);
  byTable.set(name, {
    exportName, model, fieldToAttr,
    createdAt: model._timestampAttributes?.createdAt, updatedAt: model._timestampAttributes?.updatedAt
  });
}

const columnsFile = path.join(process.env.TEMP ?? '.', 'table-columns.json');
const tableColumns = fs.existsSync(columnsFile) ? JSON.parse(fs.readFileSync(columnsFile, 'utf8')) : {};

// ---------- SQL tokenizer / parser ----------
function tokenize(sql) {
  const tokens = [];
  const re = /\s*(?:(--[^\n]*)|('(?:[^']|'')*')|("(?:[^"]|"")*")|(:[A-Za-z_][A-Za-z0-9_]*)|(\d+(?:\.\d+)?)|(::|<>|!=|<=|>=|=|<|>|\(|\)|,|\.|\*)|([A-Za-z_][A-Za-z0-9_]*)|(\S))/y;
  let m;
  while (re.lastIndex < sql.length && (m = re.exec(sql))) {
    if (m[1]) continue;
    if (m[2]) tokens.push({ k: 'str', v: m[2].slice(1, -1).replace(/''/g, "'") });
    else if (m[3]) tokens.push({ k: 'qid', v: m[3].slice(1, -1) });
    else if (m[4]) tokens.push({ k: 'param', v: m[4].slice(1) });
    else if (m[5]) tokens.push({ k: 'num', v: Number(m[5]) });
    else if (m[6]) tokens.push({ k: 'op', v: m[6] });
    else if (m[7]) tokens.push({ k: 'id', v: m[7], u: m[7].toUpperCase() });
    else if (m[8]) throw new Error(`unsupported character ${m[8]}`);
    else if (!m[0].trim()) break;
  }
  return tokens;
}
class Parser {
  constructor(tokens) { this.t = tokens; this.i = 0; }
  peek(o = 0) { return this.t[this.i + o]; }
  kw(word) { const x = this.peek(); return x && x.k === 'id' && x.u === word; }
  eatKw(word) { if (this.kw(word)) { this.i += 1; return true; } return false; }
  needKw(word) { if (!this.eatKw(word)) throw new Error(`expected ${word} at ${JSON.stringify(this.peek())}`); }
  isOp(v) { const x = this.peek(); return x && x.k === 'op' && x.v === v; }
  eatOp(v) { if (this.isOp(v)) { this.i += 1; return true; } return false; }
  needOp(v) { if (!this.eatOp(v)) throw new Error(`expected ${v} at ${JSON.stringify(this.peek())}`); }
  done() { return this.i >= this.t.length; }
  ident() {
    const x = this.peek();
    if (!x || (x.k !== 'id' && x.k !== 'qid')) throw new Error(`expected identifier at ${JSON.stringify(x)}`);
    this.i += 1;
    return x.k === 'id' ? x.v.toLowerCase() : x.v;
  }
  // [alias.]column
  column(alias) {
    let name = this.ident();
    if (this.eatOp('.')) {
      if (alias && name !== alias) throw new Error(`foreign alias ${name}`);
      if (!alias) throw new Error('qualified column without alias');
      name = this.ident();
    }
    return name;
  }
  value({ allowNull = false } = {}) {
    const x = this.peek();
    if (!x) throw new Error('expected value');
    if (x.k === 'param') {
      this.i += 1;
      const value = { k: 'param', v: x.v };
      if (this.eatOp('::')) value.cast = this.ident();
      return value;
    }
    if (x.k === 'id' && x.u === 'CAST' && this.peek(1)?.v === '(' && this.peek(2)?.k === 'param') {
      this.i += 2;
      const value = { k: 'param', v: this.peek().v };
      this.i += 1;
      this.needKw('AS');
      value.cast = this.ident();
      this.needOp(')');
      return value;
    }
    if (x.k === 'str') { this.i += 1; return { k: 'lit', v: x.v }; }
    if (x.k === 'num') { this.i += 1; return { k: 'lit', v: x.v }; }
    if (x.k === 'op' && x.v === '-' ) throw new Error('negative');
    if (x.k === 'id' && (x.u === 'TRUE' || x.u === 'FALSE')) { this.i += 1; return { k: 'lit', v: x.u === 'TRUE' }; }
    if (x.k === 'id' && x.u === 'NULL' && allowNull) { this.i += 1; return { k: 'lit', v: null }; }
    if (x.k === 'id' && (x.u === 'NOW' || x.u === 'CURRENT_TIMESTAMP')) {
      this.i += 1;
      if (x.u === 'NOW') { this.needOp('('); this.needOp(')'); }
      return { k: 'now' };
    }
    throw new Error(`unsupported value ${JSON.stringify(x)}`);
  }
  columns(alias) {
    const cols = [];
    do {
      const column = this.column(alias);
      let as = column;
      if (this.eatKw('AS')) as = this.ident();
      cols.push({ column, as });
    } while (this.eatOp(','));
    return cols;
  }
  conditions(alias) {
    const conds = [];
    do {
      // (:p IS NULL OR cond) / (:p = 'literal' OR cond): the condition applies only when the guard is false.
      if (this.isOp('(') && this.peek(1)?.k === 'param') {
        this.needOp('(');
        const param = this.peek().v;
        this.i += 1;
        let guard;
        if (this.eatKw('IS')) { this.needKw('NULL'); guard = { kind: 'null', param }; }
        else { this.needOp('='); const lit = this.value(); if (lit.k !== 'lit') throw new Error('optional guard must compare with a literal'); guard = { kind: 'eq', param, lit: lit.v }; }
        this.needKw('OR');
        const [cond, ...more] = this.conditions(alias);
        if (more.length) throw new Error('optional filter with several conditions');
        this.needOp(')');
        conds.push({ op: 'optional', guard, cond });
        continue;
      }
      const column = this.column(alias);
      if (this.eatKw('IS')) {
        const not = this.eatKw('NOT');
        if (this.eatKw('DISTINCT')) {
          this.needKw('FROM');
          conds.push({ column, op: not ? 'notDistinct' : 'distinct', value: this.value() });
          continue;
        }
        this.needKw('NULL');
        conds.push({ column, op: not ? 'notNull' : 'isNull' });
        continue;
      }
      let not = false;
      if (this.kw('NOT') && this.peek(1)?.u === 'IN') { this.i += 1; not = true; }
      if (this.eatKw('IN')) {
        this.needOp('(');
        const values = [];
        do values.push(this.value()); while (this.eatOp(','));
        this.needOp(')');
        if (not && values.some((v) => v.k === 'param')) throw new Error('NOT IN with a parameter list');
        conds.push({ column, op: not ? 'notIn' : 'in', values });
        continue;
      }
      const x = this.peek();
      if (!x || x.k !== 'op' || !['=', '<>', '!=', '<', '<=', '>', '>='].includes(x.v)) throw new Error(`unsupported condition at ${JSON.stringify(x)}`);
      this.i += 1;
      conds.push({ column, op: x.v === '!=' ? '<>' : x.v, value: this.value() });
    } while (this.eatKw('AND'));
    return conds;
  }
  tableWithAlias() {
    const table = this.ident();
    let alias = null;
    const x = this.peek();
    if (this.eatKw('AS')) alias = this.ident();
    else if (x && x.k === 'id' && !['WHERE', 'ORDER', 'LIMIT', 'OFFSET', 'FOR', 'SET', 'RETURNING'].includes(x.u)) alias = this.ident();
    return { table, alias };
  }
}
/** RETURNING list; * means every column of the table, each under its own name. */
function returningColumns(p, table, alias) {
  if (p.eatOp('*')) {
    const columns = tableColumns[table];
    if (!columns) throw new Error('RETURNING * without a column list');
    return columns.map((column) => ({ column, as: column }));
  }
  return p.columns(alias);
}
function parseSql(sql) {
  const p = new Parser(tokenize(sql));
  if (p.eatKw('SELECT')) {
    const star = p.isOp('*');
    // Columns may be alias-qualified; the alias is only known after FROM, so parse twice.
    const start = p.i;
    let depth = 0;
    while (!p.done() && !(depth === 0 && p.kw('FROM'))) { if (p.isOp('(')) depth += 1; if (p.isOp(')')) depth -= 1; p.i += 1; }
    p.needKw('FROM');
    const { table, alias } = p.tableWithAlias();
    const afterFrom = p.i;
    p.i = start;
    let cols;
    if (star) {
      p.i += 1;
      const columns = tableColumns[table];
      if (!columns) throw new Error('SELECT * without a column list (run dump-table-columns.cjs)');
      cols = columns.map((column) => ({ column, as: column }));
    } else cols = p.columns(alias);
    p.needKw('FROM');
    p.i = afterFrom;
    const q = { kind: 'select', table, cols, where: [], order: [], limit: null, offset: null, lock: false };
    if (p.eatKw('WHERE')) q.where = p.conditions(alias);
    if (p.eatKw('ORDER')) {
      p.needKw('BY');
      do {
        const column = p.column(alias);
        let dir = 'ASC';
        if (p.eatKw('DESC')) dir = 'DESC'; else p.eatKw('ASC');
        if (p.eatKw('NULLS')) { if (p.eatKw('LAST')) dir += ' NULLS LAST'; else { p.needKw('FIRST'); dir += ' NULLS FIRST'; } }
        q.order.push({ column, dir });
      } while (p.eatOp(','));
    }
    if (p.eatKw('LIMIT')) q.limit = p.value();
    if (p.eatKw('OFFSET')) q.offset = p.value();
    if (p.eatKw('FOR')) { p.needKw('UPDATE'); q.lock = true; }
    if (!p.done()) throw new Error(`trailing ${JSON.stringify(p.peek())}`);
    return q;
  }
  if (p.eatKw('UPDATE')) {
    const { table, alias } = p.tableWithAlias();
    p.needKw('SET');
    const set = [];
    do {
      const column = p.column(alias);
      p.needOp('=');
      set.push({ column, value: p.value({ allowNull: true }) });
    } while (p.eatOp(','));
    p.needKw('WHERE');
    const where = p.conditions(alias);
    const returning = p.eatKw('RETURNING') ? returningColumns(p, table, alias) : null;
    if (!p.done()) throw new Error(`trailing ${JSON.stringify(p.peek())}`);
    return { kind: 'update', table, set, where, returning };
  }
  if (p.eatKw('INSERT')) {
    p.needKw('INTO');
    const table = p.ident();
    p.needOp('(');
    const cols = [];
    do cols.push(p.ident()); while (p.eatOp(','));
    p.needOp(')');
    p.needKw('VALUES');
    p.needOp('(');
    const values = [];
    do values.push(p.value({ allowNull: true })); while (p.eatOp(','));
    p.needOp(')');
    if (cols.length !== values.length) throw new Error('column/value count mismatch');
    let conflict = null;
    if (p.eatKw('ON')) {
      // ON CONFLICT (cols) DO UPDATE SET col = EXCLUDED.col, ... [, updated_at = now()]
      p.needKw('CONFLICT');
      p.needOp('(');
      const target = [];
      do target.push(p.ident()); while (p.eatOp(','));
      p.needOp(')');
      p.needKw('DO');
      if (p.kw('NOTHING')) throw new Error('ON CONFLICT DO NOTHING');
      p.needKw('UPDATE');
      p.needKw('SET');
      const update = [];
      do {
        const column = p.ident();
        p.needOp('=');
        if (p.eatKw('EXCLUDED')) { p.needOp('.'); if (p.ident() !== column) throw new Error('EXCLUDED of another column'); update.push(column); }
        else { const v = p.value(); if (v.k !== 'now' || column !== 'updated_at') throw new Error('ON CONFLICT update other than EXCLUDED'); }
      } while (p.eatOp(','));
      conflict = { target, update };
    }
    const returning = p.eatKw('RETURNING') ? returningColumns(p, table, null) : null;
    if (!p.done()) throw new Error(`trailing ${JSON.stringify(p.peek())}`);
    return { kind: 'insert', table, set: cols.map((column, i) => ({ column, value: values[i] })), returning, conflict };
  }
  if (p.eatKw('DELETE')) {
    p.needKw('FROM');
    const { table, alias } = p.tableWithAlias();
    p.needKw('WHERE');
    const where = p.conditions(alias);
    if (!p.done()) throw new Error(`trailing ${JSON.stringify(p.peek())}`);
    return { kind: 'delete', table, where };
  }
  throw new Error('unsupported statement');
}

// ---------- code generation ----------
const js = (v) => (typeof v === 'string' ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : String(v));
const key = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : js(k));
function generate(q, { method, typeSelect, plain, paramName = 'params' }) {
  const info = byTable.get(q.table);
  if (!info) throw new Error(`no model for ${q.table}`);
  const used = { Op: false, fn: false, helpers: new Set() };
  const attr = (column) => {
    const a = info.fieldToAttr.get(column);
    if (!a) throw new Error(`model ${info.exportName} has no column ${column}`);
    return a;
  };
  const val = (v) => {
    if (v.k === 'param') return `${paramName}.${v.v}`;
    if (v.k === 'now') { used.fn = true; return "fn('now')"; }
    return v.v === null ? 'null' : js(v.v);
  };
  const ops = { '<>': 'ne', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte' };
  const where = (conds) => {
    const byAttr = new Map();
    const andParts = [];
    for (const c of conds) {
      if (c.op === 'optional') {
        used.Op = true;
        const value = `${paramName}.${c.guard.param}`;
        const test = c.guard.kind === 'null' ? `${value} == null` : `${value} === ${js(c.guard.lit)}`;
        andParts.push(`(${test} ? {} : ${where([c.cond])})`);
        continue;
      }
      if (c.op === 'distinct') {
        used.Op = true;
        used.helpers.add('isDistinctFrom');
        andParts.push(`isDistinctFrom('${attr(c.column)}', ${val(c.value)}, Op)`);
        continue;
      }
      const a = attr(c.column);
      if (['JSON', 'JSONB', 'ARRAY'].includes(info.model.rawAttributes[a].type.key)) throw new Error('condition on a JSON/array column');
      let expr;
      if (c.op === '=') expr = { eq: val(c.value) };
      else if (c.op === 'notDistinct') expr = { eq: `${val(c.value)} ?? null` };
      else if (c.op === 'isNull') expr = { eq: 'null' };
      else if (c.op === 'notNull') { used.Op = true; expr = { op: 'ne', v: 'null' }; }
      else if (c.op === 'in') {
        if (c.values.length === 1 && c.values[0].k === 'param') expr = { eq: val(c.values[0]) };
        else { if (c.values.some((v) => v.k === 'param')) throw new Error('mixed IN list'); used.Op = true; expr = { op: 'in', v: `[${c.values.map(val).join(', ')}]` }; }
      } else if (c.op === 'notIn') { used.Op = true; expr = { op: 'notIn', v: `[${c.values.map(val).join(', ')}]` }; }
      else { used.Op = true; expr = { op: ops[c.op], v: val(c.value) }; }
      if (!byAttr.has(a)) byAttr.set(a, []);
      byAttr.get(a).push(expr);
    }
    const parts = [];
    for (const [a, exprs] of byAttr) {
      if (exprs.length === 1 && exprs[0].eq !== undefined) parts.push(`${key(a)}: ${exprs[0].eq}`);
      else {
        used.Op = true;
        parts.push(`${key(a)}: { ${exprs.map((e) => (e.eq !== undefined ? `[Op.eq]: ${e.eq}` : `[Op.${e.op}]: ${e.v}`)).join(', ')} }`);
      }
    }
    if (andParts.length) parts.push(`[Op.and]: [${andParts.join(', ')}]`);
    return `{ ${parts.join(', ')} }`;
  };
  // Finder attributes: a bare attribute name is mapped to its column, but in an [x, alias] pair Sequelize takes x
  // as the column itself, so pairs name the column. The *Returning helpers pick from instances, so they take
  // attribute names.
  const columnList = (cols, { forFinder = false } = {}) => `[${cols.map(({ column, as }) => {
    const a = attr(column);
    if (a === as) return js(a);
    return `[${js(forFinder ? column : a)}, ${js(as)}]`;
  }).join(', ')}]`;
  const M = info.exportName;
  if (q.kind === 'select') {
    if (!typeSelect) throw new Error('SELECT without QueryTypes.SELECT');
    const opts = [`attributes: ${columnList(q.cols, { forFinder: true })}`];
    if (q.where.length) opts.push(`where: ${where(q.where)}`);
    if (q.order.length) opts.push(`order: [${q.order.map((o) => `[${js(attr(o.column))}, ${js(o.dir)}]`).join(', ')}]`);
    if (q.limit) opts.push(`limit: ${val(q.limit)}`);
    if (q.offset) opts.push(`offset: ${val(q.offset)}`);
    if (q.lock) opts.push('lock: true');
    opts.push('raw: true', 'transaction');
    return { code: `${M}.${plain ? 'findOne' : 'findAll'}({ ${opts.join(', ')} })`, used, model: M };
  }
  const values = (set) => {
    const parts = [];
    let touchesUpdatedAt = false;
    for (const s of set) {
      if (s.column === 'updated_at' && info.updatedAt) {
        if (s.value.k !== 'now') throw new Error('updated_at set to a non-now value');
        touchesUpdatedAt = true;
        continue;
      }
      if (s.column === 'created_at' && info.createdAt && s.value.k === 'now') continue;
      const a = attr(s.column);
      const typeKey = info.model.rawAttributes[a].type.key;
      let code = val(s.value);
      if (s.value.k === 'param' && (typeKey === 'JSON' || typeKey === 'JSONB' || /^jsonb?$/i.test(s.value.cast ?? ''))) {
        used.helpers.add('fromJsonText');
        code = `fromJsonText(${code})`;
      }
      if (s.value.k === 'param' && typeKey === 'ARRAY') throw new Error('array column parameter');
      parts.push(`${key(a)}: ${code}`);
    }
    return { code: `{ ${parts.join(', ')} }`, touchesUpdatedAt };
  };
  // plain: true on a write: the single returned row (or null), like Sequelize's plain query result.
  if (plain && !q.returning) throw new Error('plain write without RETURNING');
  const one = (generated) => (plain ? { ...generated, code: `${generated.code}.then((rows) => rows[0] ?? null)` } : generated);
  if (q.kind === 'update') {
    const v = values(q.set);
    const opts = [`where: ${where(q.where)}`];
    if (info.updatedAt && !v.touchesUpdatedAt) opts.push('silent: true');
    opts.push('transaction');
    if (q.returning) {
      if (!typeSelect) throw new Error('RETURNING without QueryTypes.SELECT');
      used.helpers.add('updateReturning');
      return one({ code: `updateReturning(${M}, ${v.code}, { ${opts.join(', ')} }, ${columnList(q.returning)})`, used, model: M });
    }
    return { code: `${M}.update(${v.code}, { ${opts.join(', ')} })`, used, model: M, resultChanges: true };
  }
  if (q.kind === 'insert') {
    const v = values(q.set);
    // Every NOT NULL attribute without a model default must be supplied, or Sequelize rejects the row.
    const supplied = new Set(q.set.map((s) => info.fieldToAttr.get(s.column)));
    for (const [a, def] of Object.entries(info.model.rawAttributes)) {
      if (a === info.createdAt || a === info.updatedAt) continue;
      if (def.allowNull === false && def.defaultValue === undefined && !def.autoIncrement && !supplied.has(a)) {
        throw new Error(`insert omits required ${a}`);
      }
    }
    if (q.conflict) {
      used.helpers.add('upsertReturning');
      const conflictAttrs = `[${q.conflict.target.map((c) => js(attr(c))).join(', ')}]`;
      const updateAttrs = `[${q.conflict.update.map((c) => js(attr(c))).join(', ')}]`;
      if (q.returning && !typeSelect) throw new Error('RETURNING without QueryTypes.SELECT');
      const returned = q.returning ? `, ${columnList(q.returning)}` : '';
      return one({ code: `upsertReturning(${M}, ${v.code}, ${conflictAttrs}, ${updateAttrs}, { transaction }${returned})`, used, model: M, resultChanges: !q.returning });
    }
    if (q.returning) {
      if (!typeSelect) throw new Error('RETURNING without QueryTypes.SELECT');
      used.helpers.add('insertReturning');
      return one({ code: `insertReturning(${M}, ${v.code}, { transaction }, ${columnList(q.returning)})`, used, model: M });
    }
    return { code: `${M}.create(${v.code}, { transaction })`, used, model: M, resultChanges: true };
  }
  if (q.kind === 'delete') {
    return { code: `${M}.destroy({ where: ${where(q.where)}, transaction })`, used, model: M, resultChanges: true };
  }
  throw new Error('unreachable');
}

// ---------- caller analysis: is the method's raw result consumed anywhere? ----------
const srcFiles = [];
(function collect(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collect(p); else if (e.name.endsWith('.js')) srcFiles.push(p);
  }
})(path.join(root, 'src'));
const consumedCache = new Map();
function resultConsumed(methodName) {
  if (consumedCache.has(methodName)) return consumedCache.get(methodName);
  let consumed = false;
  for (const f of srcFiles) {
    const text = fs.readFileSync(f, 'utf8');
    if (!text.includes(`.${methodName}(`)) continue;
    const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
    walk.ancestor(ast, {
      CallExpression(node, _state, ancestors) {
        if (node.callee.type !== 'MemberExpression' || node.callee.property.name !== methodName) return;
        if (node.callee.object.type === 'ThisExpression') return;
        const parent = ancestors[ancestors.length - 2];
        const grand = ancestors[ancestors.length - 3];
        const unused = (parent.type === 'AwaitExpression' && grand?.type === 'ExpressionStatement') || parent.type === 'ExpressionStatement';
        if (!unused) consumed = true;
      }
    });
  }
  consumedCache.set(methodName, consumed);
  return consumed;
}

// ---------- rewrite ----------
const report = [];
let total = 0;
let converted = 0;
for (const file of files) {
  const abs = path.resolve(file);
  let text = fs.readFileSync(abs, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
  const edits = [];
  const usedModels = new Set();
  const usedSeq = new Set();
  const usedHelpers = new Set();
  walk.simple(ast, {
    MethodDefinition(m) {
      const fnNode = m.value;
      const name = m.key.name;
      const [p0, p1] = fnNode.params;
      const restArgs = fnNode.params.length === 1 && p0.type === 'RestElement' && p0.argument.name === 'args';
      const named = p0?.type === 'AssignmentPattern' && ['params', 'replacements'].includes(p0.left.name)
        && p1?.type === 'AssignmentPattern' && p1.left.name === 'transaction';
      if (!restArgs && !named) return;
      const paramName = restArgs ? 'params' : p0.left.name;
      if (fnNode.body.body.length !== 1 || fnNode.body.body[0].type !== 'ReturnStatement') return;
      const call = fnNode.body.body[0].argument;
      if (call?.type !== 'CallExpression') return;
      const callee = call.callee;
      if (callee.type !== 'MemberExpression') return;
      const viaRows = callee.object.type === 'ThisExpression' && ['rows', 'select'].includes(callee.property.name);
      const viaQuery = callee.property.name === 'query' && callee.object.type === 'MemberExpression' && callee.object.property.name === 'db';
      if (!viaRows && !viaQuery) return;
      const [sqlNode, optsNode, txNode] = call.arguments;
      if (viaQuery && (!optsNode || optsNode.type !== 'ObjectExpression')) return;
      if (viaRows) {
        const spread = restArgs && optsNode?.type === 'SpreadElement' && optsNode.argument.name === 'args' && !txNode;
        const passed = named && optsNode?.name === paramName && txNode?.name === 'transaction';
        if (!spread && !passed) return;
      }
      let sql;
      if (sqlNode.type === 'TemplateLiteral') {
        if (sqlNode.expressions.length) return;
        sql = sqlNode.quasis[0].value.cooked;
      } else if (sqlNode.type === 'Literal' && typeof sqlNode.value === 'string') sql = sqlNode.value;
      else return;
      total += 1;
      const props = viaRows
        ? { replacements: paramName, type: 'QueryTypes.SELECT', transaction: 'transaction' }
        : Object.fromEntries(optsNode.properties.map((pr) => [pr.key.name, text.slice(pr.value.start, pr.value.end)]));
      const typeSelect = props.type === 'QueryTypes.SELECT';
      const plain = props.plain === 'true';
      if (props.replacements !== paramName || Object.keys(props).some((k) => !['replacements', 'type', 'plain', 'transaction'].includes(k))) {
        report.push({ file: path.basename(file), name, reason: 'unusual query options' });
        return;
      }
      try {
        const q = parseSql(sql);
        const g = generate(q, { method: name, typeSelect, plain, paramName });
        // Through this.rows, a write without RETURNING resolved to [] (no rows); model writes resolve to counts.
        if (viaRows && q.kind !== 'select' && !q.returning) g.resultChanges = true;
        if (preserveShape) {
          if (q.kind !== 'select' && !q.returning) {
            if (typeSelect) g.code = `${g.code}.then(() => [])`;
            else if (q.kind === 'update') g.code = `${g.code}.then(([count]) => [[], { rowCount: count }])`;
            else if (q.kind === 'delete') g.code = `${g.code}.then((count) => [[], { rowCount: count }])`;
            else g.code = `${g.code}.then(() => [[], { rowCount: 1 }])`;
          } else if (q.kind !== 'select' && !typeSelect) throw new Error('untyped RETURNING statement');
        } else if (g.resultChanges || (q.kind !== 'select' && !typeSelect)) {
          if (resultConsumed(name)) throw new Error('caller uses the raw query result');
        }
        edits.push({ start: call.start, end: call.end, code: g.code });
        if (restArgs) edits.push({ start: p0.start, end: p0.end, code: 'params = {}, transaction = undefined' });
        usedModels.add(g.model);
        if (g.used.Op) usedSeq.add('Op');
        if (g.used.fn) usedSeq.add('fn');
        for (const h of g.used.helpers) usedHelpers.add(h);
        converted += 1;
      } catch (error) {
        report.push({ file: path.basename(file), name, reason: error.message, sql: sql.replace(/\s+/g, ' ').slice(0, 160) });
      }
    }
  });
  if (!edits.length) continue;
  edits.sort((a, b) => b.start - a.start);
  for (const e of edits) text = text.slice(0, e.start) + e.code + text.slice(e.end);
  // Imports: models, sequelize operators, helpers.
  const addImport = (names, from) => {
    const re = new RegExp(`import \\{([^}]*)\\} from '${from.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}';`);
    const m = re.exec(text);
    if (m) {
      const existing = new Set(m[1].split(',').map((s) => s.trim()).filter(Boolean));
      for (const n of names) existing.add(n);
      text = text.replace(re, `import { ${[...existing].join(', ')} } from '${from}';`);
    } else {
      const lastImport = [...text.matchAll(/^import [^\r\n]*;(?=\r?$)/gm)].pop();
      const at = lastImport ? lastImport.index + lastImport[0].length : 0;
      text = `${text.slice(0, at)}${eol}import { ${[...names].join(', ')} } from '${from}';${text.slice(at)}`;
    }
  };
  if (usedSeq.size) addImport(usedSeq, 'sequelize');
  addImport(usedModels, '../config/models.js');
  if (usedHelpers.size) addImport(usedHelpers, './model-rows.js');
  if (write) fs.writeFileSync(abs, text);
  console.log(`${path.basename(file)}: ${edits.length} converted`);
}
console.log(`total ${total}, converted ${converted}, skipped ${total - converted}`);
if (argv.includes('--report')) for (const r of report) console.log(`- ${r.file} ${r.name}: ${r.reason}${r.sql ? `\n    ${r.sql}` : ''}`);
else {
  const reasons = {};
  for (const r of report) { const k = r.reason.replace(/[A-Z][A-Za-z]+|"[^"]*"|\{.*\}|\b[a-z]+_[a-z_]+\b/g, '…'); reasons[k] = (reasons[k] ?? 0) + 1; }
  console.log(Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join('\n'));
}
