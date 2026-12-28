import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';

after(() => sequelize.close());

test('integration tests run against the dedicated test database with every migration applied', async () => {
  const [[{ database }]] = await sequelize.query('SELECT current_database() AS database');
  assert.match(database, /_test$/);
  const [rows] = await sequelize.query("SELECT id FROM schema_migrations WHERE id = '195-inventory-movements-brin'");
  assert.equal(rows.length, 1, 'the latest migration must be applied');
});
