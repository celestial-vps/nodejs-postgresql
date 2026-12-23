// Runs the accounting consolidation repository (raw SQL rewritten as model queries) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { StoreBranch } from '../src/config/models.js';
import { AccountingConsolidationRepository } from '../src/repositories/accounting-consolidation-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createConsolidationFixtures } from './support/consolidation-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('accounting consolidation repository: entity branches, trial balances and eliminations', async () => {
  const repository = new AccountingConsolidationRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const f = await createConsolidationFixtures(user.id, t);
    assert.deepEqual((await repository.statementStoreBranches2({ ids: [f.first.id, f.other.id], entityId: f.parent.id }, t)).map((row) => row.code), [f.other.code],
      'only branches of another entity conflict');

    const trial = await repository.trialBalanceAccountingJournalLines(f.period, t);
    assert.deepEqual(trial.map((row) => [row.accountCode, row.debit, row.credit, row.balance]),
      [[f.cash.code, '150.25', '0.00', '150.25'], [f.revenue.code, '0.00', '150.25', '-150.25']], 'only the entity branches and the period');
    const eliminations = await repository.trialBalanceAccountingIntercompanyEliminations(f.period, t);
    assert.deepEqual(eliminations.map((row) => [row.accountCode, row.debit, row.credit, row.balance]), [
      [f.cash.code, '0.00', '10.50', '-10.50'], [f.revenue.code, '50.50', '0.00', '50.50'], [f.payable.code, '0.00', '40.00', '-40.00']
    ]);
    assert.deepEqual(await repository.trialBalanceAccountingIntercompanyEliminations({ ...f.period, from: '2090-01-01', to: '2090-01-31' }, t), []);
    const listed = await repository.listEliminations({ entityId: f.parent.id }, t);
    assert.deepEqual(listed.map((row) => [row.entryDate, row.amount, row.counterpartyName]),
      [['2091-05-01', '5.00', f.sister.name], ['2091-03-16', '10.50', f.sister.name], ['2091-03-15', '40.00', f.sister.name]]);
    const [created] = await repository.createEliminationInsertAccountingIntercompanyEliminations({
      id: randomUUID(), entityId: f.parent.id, counterpartyEntityId: f.sister.id, entryDate: '2091-06-01', reference: `IT-${randomUUID().slice(0, 8)}`,
      description: 'baru', amount: 12.3, debitAccountId: f.cash.id, creditAccountId: f.payable.id, userId: user.id
    }, t);
    assert.equal(created.amount, '12.30');

    assert.deepEqual(await repository.statementUpdateStoreBranches({ id: f.parent.id }, t), [[], { rowCount: 2 }]);
    assert.deepEqual(await repository.statementStoreBranches3({ entityId: f.parent.id }, t), []);
    assert.deepEqual(await repository.statementUpdateStoreBranches2({ entityId: f.sister.id, branchIds: [f.first.id] }, t), [[], { rowCount: 1 }]);
    assert.equal((await StoreBranch.findByPk(f.first.id, { transaction: t })).legalEntityId, f.sister.id);
  });
});
