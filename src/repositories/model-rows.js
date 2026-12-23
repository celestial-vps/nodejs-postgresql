/**
 * Helpers that let model calls return the same row shapes the replaced SQL statements returned
 * (`INSERT/UPDATE ... RETURNING col AS "alias"` with QueryTypes.SELECT gives an array of plain rows).
 */

/** Picks `attributes` (an attribute name or an [attribute, alias] pair) from a model instance. */
function pick(instance, attributes) {
  const values = instance.get({ plain: true });
  const row = {};
  for (const entry of attributes) {
    const [attribute, alias] = Array.isArray(entry) ? entry : [entry, entry];
    row[alias] = values[attribute] ?? null;
  }
  return row;
}

/** Model.create, returning `[row]` with only the requested attributes. */
export async function insertReturning(model, values, options, attributes) {
  const created = await model.create(values, { ...options, returning: true });
  return [pick(created, attributes)];
}

/** Model.update, returning the updated rows with only the requested attributes. */
export async function updateReturning(model, values, options, attributes) {
  const [, updated] = await model.update(values, { ...options, returning: true });
  return (updated ?? []).map((instance) => pick(instance, attributes));
}

/** Exact `a - b` for numeric strings (pg returns numeric/decimal sums as strings); keeps the larger scale. */
export function decimalSubtract(a, b) {
  const parse = (value) => {
    const [whole, fraction = ''] = String(value ?? '0').split('.');
    return { whole, fraction };
  };
  const left = parse(a);
  const right = parse(b);
  const scale = Math.max(left.fraction.length, right.fraction.length);
  const scaled = ({ whole, fraction }) => {
    const negative = whole.startsWith('-');
    const digits = BigInt(`${whole.replace('-', '') || '0'}${fraction.padEnd(scale, '0')}`);
    return negative ? -digits : digits;
  };
  const difference = scaled(left) - scaled(right);
  const sign = difference < 0n ? '-' : '';
  const digits = (difference < 0n ? -difference : difference).toString().padStart(scale + 1, '0');
  return scale ? `${sign}${digits.slice(0, -scale)}.${digits.slice(-scale)}` : `${sign}${digits}`;
}

/** Exact sum of numeric strings or numbers of any scale; the result keeps the largest scale ('0' for no values). */
export function sumNumeric(values) {
  const texts = values.map((value) => String(value ?? 0));
  const scale = Math.max(0, ...texts.map((text) => (text.split('.')[1] ?? '').length));
  return texts.reduce((total, value) => decimalSubtract(total, decimalSubtract('0', value)), (0).toFixed(scale));
}

/** Exact comparison of numeric strings: negative, zero or positive like `a - b`. */
export function compareDecimals(a, b) {
  const difference = decimalSubtract(a, b);
  if (difference.startsWith('-')) return -1;
  return /[1-9]/.test(difference) ? 1 : 0;
}

/** Exact sum of numeric strings with `scale` decimals, e.g. sumDecimals(['1.5', '2.25'], 3) === '3.750'. */
export function sumDecimals(values, scale) {
  return values.reduce((total, value) => decimalSubtract(total, decimalSubtract('0', value)), (0).toFixed(scale));
}

/** Exact `round(value, scale)` for a numeric string, half away from zero like PostgreSQL numeric (`::numeric(p, scale)`). */
export function roundDecimal(value, scale) {
  const text = String(value ?? '0').trim();
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text.replace(/^[-+]/, '').split('.');
  const kept = BigInt(`${whole || '0'}${fraction.slice(0, scale).padEnd(scale, '0')}`);
  const rounded = (fraction[scale] ?? '0') >= '5' ? kept + 1n : kept;
  const digits = rounded.toString().padStart(scale + 1, '0');
  const result = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return negative && rounded !== 0n ? `-${result}` : result;
}

/** Finder attributes for every column of the model under its column name, like `SELECT t.*`. */
export function columnAttributes(model) {
  return Object.entries(model.rawAttributes).map(([attribute, definition]) => {
    const column = definition.field ?? attribute;
    return column === attribute ? attribute : [column, column];
  });
}

/** Finder attributes for the given columns only, each under its column name. */
export function pickColumns(model, columns) {
  const byColumn = new Map(Object.entries(model.rawAttributes).map(([attribute, definition]) => [definition.field ?? attribute, attribute]));
  return columns.map((column) => {
    const attribute = byColumn.get(column);
    if (!attribute) throw new Error(`${model.name} has no column ${column}`);
    return attribute === column ? attribute : [column, column];
  });
}

/** [attribute, column] pairs for the *Returning helpers, so returned rows are keyed by column like `RETURNING *`. */
export function columnAliases(model) {
  return Object.entries(model.rawAttributes).map(([attribute, definition]) => [attribute, definition.field ?? attribute]);
}

/**
 * INSERT ... ON CONFLICT (conflictAttributes) DO UPDATE SET <updateAttributes> through bulkCreate. With `attributes`
 * it resolves to `[row]` read back by the conflict key (like RETURNING); otherwise to the bulkCreate result.
 */
export async function upsertReturning(model, values, conflictAttributes, updateAttributes, options, attributes = null) {
  const timestamps = model._timestampAttributes?.updatedAt ? [model._timestampAttributes.updatedAt] : [];
  const created = await model.bulkCreate([values], {
    ...options, conflictAttributes, updateOnDuplicate: [...new Set([...updateAttributes, ...timestamps])]
  });
  if (!attributes) return created;
  const where = Object.fromEntries(conflictAttributes.map((attribute) => [attribute, values[attribute]]));
  const row = await model.findOne({ where, transaction: options.transaction });
  return row ? [pick(row, attributes)] : [];
}

/** Where fragment for `attribute IS DISTINCT FROM value` (NULL-safe inequality). */
export function isDistinctFrom(attribute, value, Op) {
  return value == null
    ? { [attribute]: { [Op.ne]: null } }
    : { [Op.or]: [{ [attribute]: null }, { [attribute]: { [Op.ne]: value } }] };
}

/** Where fragment for `attribute IS NOT DISTINCT FROM value` (NULL-safe equality). */
export function isNotDistinctFrom(attribute, value) {
  return { [attribute]: value ?? null };
}

/**
 * Callers of the old SQL passed JSON columns as already-serialised text (the database parsed it).
 * Model attributes take the value itself, so parse text here to avoid storing a JSON string.
 */
export function fromJsonText(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}
