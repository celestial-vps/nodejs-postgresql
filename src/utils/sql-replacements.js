/**
 * Sequelize expands an empty array replacement to nothing, so `IN (:ids)` with `ids: []` becomes `IN ()`, a syntax
 * error. For every name used as `IN (:name)` whose value is an empty array, this returns options where that value is
 * `[null]`: `x IN (NULL)` matches no row, which is what an empty list means. `NOT IN` is left alone on purpose, because
 * `NOT IN (NULL)` also matches no row while an empty `NOT IN` list should match every row.
 */
export function withSafeEmptyInLists(sql, options) {
  const replacements = options?.replacements;
  if (typeof sql !== 'string' || !replacements || typeof replacements !== 'object' || Array.isArray(replacements)) return options;
  let changed = null;
  for (const match of sql.matchAll(/(\bNOT\s+)?\bIN\s*\(\s*:([A-Za-z_]\w*)\s*\)/gi)) {
    const [, negated, name] = match;
    if (negated || !Array.isArray(replacements[name]) || replacements[name].length) continue;
    changed ??= { ...replacements };
    changed[name] = [null];
  }
  return changed ? { ...options, replacements: changed } : options;
}
