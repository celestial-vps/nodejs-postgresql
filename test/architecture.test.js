import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * Layering rule: only src/repositories (and src/config) talk to the database. Services, controllers, routes,
 * middleware and utils use repositories and the TransactionManager, never Sequelize, models or SQL directly.
 */
const LAYERS = ['services', 'controllers', 'routes', 'middleware', 'utils'];
const RULES = [
  [/from 'sequelize'/, "imports from 'sequelize'"],
  [/from '\.\.\/config\/database\.js'/, 'imports the database connection'],
  [/from '\.\.\/config\/models\.js'/, 'imports Sequelize models'],
  [/(?<![\w$])(?<![^.]\.)Op\.\w/, 'uses Sequelize operators'],
  [/(?<![\w.$])(db|database|sequelize|sequelizeClient)\.(query|transaction|literal|fn|col|where|authenticate)\(/, 'calls the database handle directly'],
  [/\b(SELECT|UPDATE|DELETE)\s+[\w"*]+[\s\S]{0,40}\b(FROM|SET|WHERE)\b|\bINSERT\s+INTO\b/, 'contains SQL']
];

/**
 * Instance methods of a loaded model run SQL too (record.update(...) is an UPDATE). Outside repositories they go
 * through RecordRepository (records.update(record, ...)). A receiver ending in one of these names is not a model:
 * repositories, services, the transaction manager, crypto objects (cipher.update, hash.update) and collections.
 */
const INSTANCE_WRITE = /(?<![\w$])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.(update|save|destroy|reload|increment|decrement|restore)\(/g;
const NOT_A_MODEL = /(repository|Repository|Service|service|transactionManager|transactions|Manager|records|Records|cache|redis|Map|Set|map|set|cipher|Cipher|hash|Hash|hmac|Hmac)$/;

function instanceWrites(source) {
  const found = [];
  for (const match of source.matchAll(INSTANCE_WRITE)) {
    const receiver = match[1];
    const last = receiver.split('.').pop();
    if (NOT_A_MODEL.test(last) || /^[A-Z]/.test(last)) continue;
    found.push(`${receiver}.${match[2]}()`);
  }
  return found;
}

test('only repositories access the database', () => {
  const violations = [];
  for (const layer of LAYERS) {
    for (const name of readdirSync(`src/${layer}`).filter((file) => file.endsWith('.js'))) {
      const source = readFileSync(`src/${layer}/${name}`, 'utf8');
      for (const [pattern, message] of RULES) if (pattern.test(source)) violations.push(`src/${layer}/${name} ${message}`);
      const writes = instanceWrites(source);
      if (writes.length) violations.push(`src/${layer}/${name} calls model instance methods ${[...new Set(writes)].join(', ')}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('the instance-write rule tells model calls apart from repositories and crypto', () => {
  assert.deepEqual(instanceWrites('await order.update({ status }, { transaction }); await allocation.lot.save();'),
    ['order.update()', 'allocation.lot.save()']);
  assert.deepEqual(instanceWrites([
    'records.update(order, {});', 'sqlRepository.update(x);', 'vendorService.update(id, input);', 'transactionManager.run(fn);',
    'cipher.update(data);', 'createHash("sha256").update(value);', 'seen.set(a);', 'Model.update({}, {});'
  ].join('\n')), []);
});
