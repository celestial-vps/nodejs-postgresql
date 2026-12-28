import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { AuditLog } from '../src/config/models.js';
import { createUser, deleteFixtures } from './helpers.js';

// audit_logs is partitioned by month (migration 194). These checks cover what the app relies on: inserts land in
// the right month, the table stays immutable, and deleting a user still nulls user_id through the partitions.
const createdIds = [];
const select = (sql, replacements) => sequelize.query(sql, { type: sequelize.QueryTypes.SELECT, replacements });

function auditRow(overrides = {}) {
  const id = randomUUID();
  createdIds.push(id);
  return {
    id, action: 'it.partition', resourceType: 'it', method: 'POST', path: '/it', statusCode: 201, outcome: 'success',
    ...overrides
  };
}

after(async () => {
  if (createdIds.length) {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query("SET LOCAL app.allow_audit_mutation = 'on'", { transaction });
      await sequelize.query('DELETE FROM audit_logs WHERE id IN (:ids)', { replacements: { ids: createdIds }, transaction });
    });
  }
  await deleteFixtures();
  await sequelize.close();
});

test('audit_logs is partitioned with the current and next three months ready', async () => {
  const [{ kind }] = await select("SELECT relkind AS kind FROM pg_class WHERE oid = 'audit_logs'::regclass");
  assert.equal(kind, 'p');
  const [{ created }] = await select('SELECT ensure_audit_log_partitions(3) AS created');
  assert.equal(created, 0, 'migration already created them, so a re-run creates nothing');
  const partitions = (await select(`SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
    WHERE i.inhparent = 'audit_logs'::regclass`)).map((row) => row.relname);
  for (let offset = 0; offset <= 3; offset += 1) {
    const now = new Date();
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const name = `audit_logs_${month.getUTCFullYear()}_${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
    assert.ok(partitions.includes(name), `${name} exists`);
  }
  assert.ok(partitions.includes('audit_logs_default'));
});

test('the model inserts into the partition of its month; rows outside every month go to the default', async () => {
  const current = await AuditLog.create(auditRow());
  const future = await AuditLog.create(auditRow({ createdAt: new Date('2099-06-15T00:00:00Z') }));
  const rows = await select('SELECT id, tableoid::regclass::text AS partition FROM audit_logs WHERE id IN (:ids)',
    { ids: [current.id, future.id] });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row.partition]));
  const now = new Date();
  assert.equal(byId[current.id], `audit_logs_${now.getUTCFullYear()}_${String(now.getUTCMonth() + 1).padStart(2, '0')}`);
  assert.equal(byId[future.id], 'audit_logs_default');
});

test('partitioned audit rows stay immutable', async () => {
  const row = await AuditLog.create(auditRow());
  await assert.rejects(
    sequelize.query("UPDATE audit_logs SET action = 'tampered' WHERE id = :id", { replacements: { id: row.id } }),
    (error) => error.original?.hint === 'audit_history_immutable'
  );
  await assert.rejects(
    sequelize.query('DELETE FROM audit_logs WHERE id = :id', { replacements: { id: row.id } }),
    (error) => error.original?.hint === 'audit_history_immutable'
  );
});

test('deleting a user still sets user_id to null on its partitioned audit rows', async () => {
  const user = await createUser('admin');
  const row = await AuditLog.create(auditRow({ userId: user.id }));
  await sequelize.query('DELETE FROM users WHERE id = :id', { replacements: { id: user.id } });
  const [stored] = await select('SELECT user_id FROM audit_logs WHERE id = :id', { id: row.id });
  assert.equal(stored.user_id, null);
});
