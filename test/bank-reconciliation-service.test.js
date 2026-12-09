import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryTypes } from 'sequelize';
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

test('previews exact bank ledger matches without reusing a journal line', async () => {
  const db = {
    query: async (sql, options) => {
      if (sql.includes('FROM accounting_accounts')) return [{ id: 'account-1' }];
      if (sql.includes('FROM accounting_journal_lines')) {
        return options.replacements.signedAmount === '100.00'
          ? [{ journalLineId: 'line-1', entryDate: '2026-12-01', description: 'Sale settlement' }]
          : [];
      }
      throw new Error('Unexpected query');
    }
  };
  const service = createBankReconciliationService({ db });
  const result = await service.preview(input);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.reviewCount, 1);
  assert.equal(result.lines[0].matchStatus, 'matched');
  assert.equal(result.lines[1].matchStatus, 'unmatched');
});

test('reports ambiguous candidates for human review', async () => {
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM accounting_accounts')) return [{ id: 'account-1' }];
      if (sql.includes('FROM accounting_journal_lines')) {
        return [
          { journalLineId: 'line-1', entryDate: '2026-12-01', description: 'Deposit A' },
          { journalLineId: 'line-2', entryDate: '2026-12-01', description: 'Deposit B' }
        ];
      }
      throw new Error('Unexpected query');
    }
  };
  const service = createBankReconciliationService({ db });
  const result = await service.preview({ ...input, lines: [input.lines[0]] });

  assert.equal(result.lines[0].matchStatus, 'ambiguous');
  assert.equal(result.lines[0].journalLineId, null);
});

test('rejects accounts that are not active asset accounts', async () => {
  const db = { query: async (_sql, options) => {
    assert.equal(options.type, QueryTypes.SELECT);
    return [];
  } };
  const service = createBankReconciliationService({ db });

  await assert.rejects(() => service.preview(input), { code: 'BANK_ACCOUNT_NOT_FOUND' });
});

test('lists eligible journal candidates for a saved unmatched statement line', async () => {
  const db = {
    query: async (sql) => {
      if (sql.includes('FROM accounting_bank_reconciliation_lines l')) {
        return [{
          id: 'statement-line-1',
          accountId: 'account-1',
          transactionDate: '2026-12-01',
          description: 'Sale deposit',
          direction: 'in',
          amount: '100.00',
          matchStatus: 'ambiguous'
        }];
      }
      if (sql.includes('FROM accounting_journal_lines jl')) {
        return [{ journalLineId: 'journal-line-1', entryDate: '2026-12-01', description: 'Sale' }];
      }
      throw new Error('Unexpected query');
    }
  };
  const service = createBankReconciliationService({ db });
  const lines = await service.listLines('reconciliation-1');

  assert.equal(lines[0].candidates.length, 1);
  assert.equal(lines[0].candidates[0].journalLineId, 'journal-line-1');
});

test('manually matches a statement line only to a valid bank journal line and refreshes counts', async () => {
  const statements = [];
  const db = {
    transaction: (callback) => callback('transaction'),
    query: async (sql, options) => {
      statements.push(sql);
      if (sql.includes('FROM accounting_bank_reconciliation_lines l') && sql.includes('FOR UPDATE OF l')) {
        return [{
          id: 'statement-line-1',
          transactionDate: '2026-12-01',
          direction: 'in',
          amount: '100.00',
          matchStatus: 'ambiguous',
          accountId: 'account-1'
        }];
      }
      if (sql.includes('FOR UPDATE OF jl')) {
        assert.equal(options.replacements.journalLineId, 'journal-line-1');
        return [{ id: 'journal-line-1' }];
      }
      return [];
    }
  };
  const service = createBankReconciliationService({ db });
  const result = await service.matchLine('reconciliation-1', 'statement-line-1', 'journal-line-1', 'admin-1');

  assert.equal(result.matchStatus, 'matched');
  assert.ok(statements.some((sql) => sql.includes('matched_count = matched_count + 1')));
  assert.ok(statements.some((sql) => sql.includes('matched_by = :actorId')));
});

test('rejects manual matches that do not exactly satisfy bank statement constraints', async () => {
  const db = {
    transaction: (callback) => callback('transaction'),
    query: async (sql) => {
      if (sql.includes('FOR UPDATE OF l')) {
        return [{
          id: 'statement-line-1',
          transactionDate: '2026-12-01',
          direction: 'out',
          amount: '100.00',
          matchStatus: 'unmatched',
          accountId: 'account-1'
        }];
      }
      if (sql.includes('FOR UPDATE OF jl')) return [];
      throw new Error('Unexpected query');
    }
  };
  const service = createBankReconciliationService({ db });

  await assert.rejects(
    () => service.matchLine('reconciliation-1', 'statement-line-1', 'wrong-direction-journal', 'admin-1'),
    { code: 'INVALID_BANK_MATCH' }
  );
});
