import test from 'node:test';
import assert from 'node:assert/strict';
import { withSafeEmptyInLists } from '../src/utils/sql-replacements.js';

test('empty arrays used in IN lists become [null]', () => {
  const options = { replacements: { ids: [], status: 'open' }, type: 'SELECT' };
  const result = withSafeEmptyInLists('SELECT * FROM t WHERE id IN (:ids) AND status = :status', options);
  assert.deepEqual(result, { replacements: { ids: [null], status: 'open' }, type: 'SELECT' });
  assert.deepEqual(options.replacements.ids, [], 'the caller options are not mutated');
});

test('non-empty arrays, NOT IN lists and other uses are left unchanged', () => {
  const options = { replacements: { ids: ['a'], other: [], excluded: [] } };
  const sql = 'SELECT * FROM t WHERE id IN ( :ids ) AND x = ANY(ARRAY[:other]::uuid[]) AND y NOT IN (:excluded)';
  assert.equal(withSafeEmptyInLists(sql, options), options);
  assert.equal(withSafeEmptyInLists('SELECT 1', undefined), undefined);
  assert.equal(withSafeEmptyInLists({ query: 'x' }, options), options);
});
