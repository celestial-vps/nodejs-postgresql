import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountingAccount, AccountingBankReconciliationLine } from '../src/config/models.js';
import { BankReconciliationRepository } from '../src/repositories/bank-reconciliation-repository.js';
import { createBankReconciliationService } from '../src/services/bank-reconciliation-service.js';

const input = {
  accountId: 'account-1',
  statementReference: 'STMT-2026-12',
  statementDate: '2026-12-01',
  lines: [
    { transactionDate: '2026-12-01', description: 'Sale deposit', reference: 'R-1', direction: 'in', amount: '100.00' },
    { transactionDate: '2026-12-01', description: 'Bank fee', direction: 'out', amount: '5.00' }
  ]
};
const unexpectedDb = { query: async (sql) => { throw new Error(`Unexpected query: ${sql}`); } };

/** The bank account check reads AccountingAccount. */
function stubActiveAccount(t, rows = [{ id: 'account-1' }]) {
  return t.mock.method(AccountingAccount, 'findAll', async () => rows);
}
/** Replaces one repository method (journal candidate and statement line reads are model queries in the repository). */
const stubRepository = (t, name, implementation) => t.mock.method(BankReconciliationRepository.prototype, name, implementation);

test('previews exact bank ledger matches without reusing a journal line', async (t) => {
  stubActiveAccount(t);
  stubRepository(t, 'statementAccountingJournalLines', async ({ signedAmount }) => (signedAmount === '100.00'
    ? [{ journalLineId: 'line-1', entryDate: '2026-12-01', description: 'Sale settlement' }]
    : []));
  const service = createBankReconciliationService({ db: unexpectedDb });
  const result = await service.preview(input);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.reviewCount, 1);
  assert.equal(result.lines[0].matchStatus, 'matched');
  assert.equal(result.lines[1].matchStatus, 'unmatched');
});

test('reports ambiguous candidates for human review', async (t) => {
  stubActiveAccount(t);
  stubRepository(t, 'statementAccountingJournalLines', async () => [
    { journalLineId: 'line-1', entryDate: '2026-12-01', description: 'Deposit A' },
    { journalLineId: 'line-2', entryDate: '2026-12-01', description: 'Deposit B' }
  ]);
  const service = createBankReconciliationService({ db: unexpectedDb });
  const result = await service.preview({ ...input, lines: [input.lines[0]] });

  assert.equal(result.lines[0].matchStatus, 'ambiguous');
  assert.equal(result.lines[0].journalLineId, null);
});

test('rejects accounts that are not active asset accounts', async (t) => {
  const lookup = stubActiveAccount(t, []);
  const service = createBankReconciliationService({ db: unexpectedDb });

  await assert.rejects(() => service.preview(input), { code: 'BANK_ACCOUNT_NOT_FOUND' });
  assert.deepEqual(lookup.mock.calls[0].arguments[0].where, { id: 'account-1', active: true, type: 'asset' });
});

test('lists eligible journal candidates for a saved unmatched statement line', async (t) => {
  stubRepository(t, 'listLines', async () => [{
    id: 'statement-line-1',
    accountId: 'account-1',
    transactionDate: '2026-12-01',
    description: 'Sale deposit',
    direction: 'in',
    amount: '100.00',
    matchStatus: 'ambiguous'
  }]);
  const candidates = stubRepository(t, 'statementAccountingJournalLines2', async () => [
    { journalLineId: 'journal-line-1', entryDate: '2026-12-01', description: 'Sale' }
  ]);
  const service = createBankReconciliationService({ db: unexpectedDb });
  const lines = await service.listLines('reconciliation-1');

  assert.equal(lines[0].candidates.length, 1);
  assert.equal(lines[0].candidates[0].journalLineId, 'journal-line-1');
  assert.equal(candidates.mock.calls[0].arguments[0].lineId, 'statement-line-1', 'other lines of the reconciliation exclude their matches');
});

test('manually matches a statement line only to a valid bank journal line and refreshes counts', async (t) => {
  const lineUpdate = t.mock.method(AccountingBankReconciliationLine, 'update', async () => [1]);
  stubRepository(t, 'matchLine', async (_params, transaction) => {
    assert.equal(transaction, 'transaction');
    return [{ id: 'statement-line-1', transactionDate: '2026-12-01', direction: 'in', amount: '100.00', matchStatus: 'ambiguous', accountId: 'account-1' }];
  });
  stubRepository(t, 'statementAccountingJournalLines3', async ({ journalLineId }) => {
    assert.equal(journalLineId, 'journal-line-1');
    return [{ id: 'journal-line-1' }];
  });
  const counts = stubRepository(t, 'statementUpdateAccountingBankReconciliations', async () => [[], { rowCount: 1 }]);
  const service = createBankReconciliationService({ db: { transaction: (callback) => callback('transaction') } });
  const result = await service.matchLine('reconciliation-1', 'statement-line-1', 'journal-line-1', 'admin-1');

  assert.equal(result.matchStatus, 'matched');
  assert.deepEqual(counts.mock.calls[0].arguments, [{ reconciliationId: 'reconciliation-1' }, 'transaction']);
  const [values, options] = lineUpdate.mock.calls[0].arguments;
  assert.equal(values.journalLineId, 'journal-line-1');
  assert.equal(values.matchedBy, 'admin-1');
  assert.equal(values.matchStatus, 'matched');
  assert.deepEqual(options.where, { id: 'statement-line-1' });
  assert.equal(options.transaction, 'transaction');
});

test('rejects manual matches that do not exactly satisfy bank statement constraints', async (t) => {
  stubRepository(t, 'matchLine', async () => [
    { id: 'statement-line-1', transactionDate: '2026-12-01', direction: 'out', amount: '100.00', matchStatus: 'unmatched', accountId: 'account-1' }
  ]);
  stubRepository(t, 'statementAccountingJournalLines3', async () => []);
  const service = createBankReconciliationService({ db: { transaction: (callback) => callback('transaction') } });

  await assert.rejects(
    () => service.matchLine('reconciliation-1', 'statement-line-1', 'wrong-direction-journal', 'admin-1'),
    { code: 'INVALID_BANK_MATCH' }
  );
});
