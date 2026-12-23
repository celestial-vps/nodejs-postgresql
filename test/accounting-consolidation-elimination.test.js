import test from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { AccountingAccount, AccountingIntercompanyElimination, LegalEntity } from '../src/config/models.js';
import { modelInstance } from './support/model-stubs.js';
import { accountingConsolidationService } from '../src/services/accounting-consolidation-service.js';

const input = {
  entityId: 'e1', counterpartyEntityId: 'e2', entryDate: '2026-12-31', reference: 'ELIM-1', description: 'Eliminasi',
  amount: '1000.00', debitAccountId: 'a1', creditAccountId: 'a2',
};

/** Entity and account checks and the insert are model calls; returns the recorded inserts. */
function stubQuery(t, { entities, accounts }) {
  const inserts = [];
  t.mock.method(LegalEntity, 'findAll', async () => entities);
  t.mock.method(AccountingAccount, 'findAll', async () => accounts);
  t.mock.method(AccountingIntercompanyElimination, 'create', async (values) => {
    inserts.push(values);
    return modelInstance({ ...values, id: 'elim-1' });
  });
  t.mock.method(sequelize, 'query', async (sql) => { throw new Error(`Unexpected query: ${sql}`); });
  return inserts;
}
test('creates an elimination when both entities and both accounts are active', async (t) => {
  const inserts = stubQuery(t, { entities: [{ id: 'e1' }, { id: 'e2' }], accounts: [{ id: 'a1' }, { id: 'a2' }] });
  const row = await accountingConsolidationService.createElimination(input, 'user-1');
  assert.deepEqual([row.id, row.reference, row.amount], ['elim-1', 'ELIM-1', '1000.00']);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].createdBy, 'user-1');
});
test('rejects an elimination when an entity is inactive', async (t) => {
  stubQuery(t, { entities: [{ id: 'e1' }], accounts: [{ id: 'a1' }, { id: 'a2' }] });
  await assert.rejects(accountingConsolidationService.createElimination(input, 'user-1'), (error) => error.code === 'ELIMINATION_ENTITY_INVALID');
});

test('rejects an elimination when an account is inactive or both sides use the same account', async (t) => {
  stubQuery(t, { entities: [{ id: 'e1' }, { id: 'e2' }], accounts: [{ id: 'a1' }] });
  await assert.rejects(accountingConsolidationService.createElimination(input, 'user-1'), (error) => error.code === 'ELIMINATION_ACCOUNT_INVALID');
});
