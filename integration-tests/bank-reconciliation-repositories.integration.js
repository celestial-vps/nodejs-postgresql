// Runs the bank reconciliation repository (raw SQL rewritten as model queries) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { AccountingBankReconciliation, AccountingBankReconciliationLine } from '../src/config/models.js';
import { BankReconciliationRepository } from '../src/repositories/bank-reconciliation-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createBankReconciliationFixtures } from './support/bank-reconciliation-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('bank reconciliation repository: candidates, lines, locking and counters', async () => {
  const repository = new BankReconciliationRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const f = await createBankReconciliationFixtures(user.id, t);
    const base = { accountId: f.bank.id, transactionDate: '2091-03-11', reconciliationId: f.reconciliation.id, signedAmount: '100.00' };
    const candidates = await repository.statementAccountingJournalLines(base, t);
    assert.deepEqual(candidates.map((row) => [row.journalLineId, row.signedAmount]),
      [[f.exact.id, '100.00'], [f.nearby.id, '100.00'], [f.tooFar.id, '100.00']], 'same account and amount, closest date first');
    assert.deepEqual((await repository.statementAccountingJournalLines({ ...base, signedAmount: '-100.00' }, t)).map((row) => row.journalLineId), [f.outgoing.id]);
    assert.deepEqual((await repository.statementAccountingJournalLines2({ ...base, lineId: f.open.id }, t)).map((row) => row.journalLineId),
      [f.nearby.id, f.tooFar.id], 'a journal line matched by another statement line is not offered again');

    const lines = await repository.listLines({ reconciliationId: f.reconciliation.id }, t);
    assert.deepEqual(lines.map((row) => [row.id, row.accountId, row.journalDate]), [[f.matched.id, f.bank.id, '2091-03-10'], [f.open.id, f.bank.id, null]]);
    assert.equal((await repository.list({ limit: 500 }, t)).find((row) => row.id === f.reconciliation.id).accountCode, f.bank.code);

    assert.deepEqual((await repository.matchLine({ lineId: f.open.id, reconciliationId: f.reconciliation.id }, t)).map((row) => [row.accountId, row.matchStatus]),
      [[f.bank.id, 'ambiguous']]);
    assert.deepEqual(await repository.statementAccountingJournalLines3({ ...base, journalLineId: f.exact.id }, t), [], 'already used in this reconciliation');
    assert.deepEqual(await repository.statementAccountingJournalLines3({ ...base, journalLineId: f.nearby.id }, t), [{ id: f.nearby.id }]);
    assert.deepEqual(await repository.statementAccountingJournalLines3({ ...base, journalLineId: f.nearby.id, signedAmount: '99.00' }, t), []);

    await repository.statementUpdateAccountingBankReconciliations({ reconciliationId: f.reconciliation.id }, t);
    const counters = await AccountingBankReconciliation.findByPk(f.reconciliation.id, { transaction: t });
    assert.deepEqual([counters.matchedCount, counters.reviewCount], [2, 0]);

    const lineId = randomUUID();
    await repository.statementInsertAccountingBankReconciliationLines({
      id: lineId, reconciliationId: f.reconciliation.id, transactionDate: '2091-03-12', description: 'baru', reference: null, direction: 'in', amount: 100,
      journalLineId: f.nearby.id, matchStatus: 'matched', matchedBy: user.id
    }, t);
    const saved = await AccountingBankReconciliationLine.findByPk(lineId, { transaction: t });
    assert.ok(saved.matchedAt instanceof Date, 'a matched line records when it was matched');
  });
});
