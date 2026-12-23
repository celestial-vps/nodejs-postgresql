import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountingAccount, AccountingJournal, AccountingJournalLine, AccountingPeriod } from '../src/config/models.js';
import { createAccountingService } from '../src/services/accounting-service.js';

const BRANCH = 'b1';
const original = (overrides = {}) => ({
  id: 'j1', branchId: BRANCH, entryDate: '2026-12-05', description: 'Biaya sewa Desember',
  sourceType: null, sourceId: null, currencyCode: 'IDR', exchangeRate: '1.00000000',
  lines: [
    { accountId: 'rent', description: 'Sewa', debit: '1500000.00', credit: '0.00', currencyDebit: '1500000.00', currencyCredit: '0.00', revaluationCurrency: null },
    { accountId: 'cash', description: 'Kas', debit: '0.00', credit: '1500000.00', currencyDebit: '0.00', currencyCredit: '1500000.00', revaluationCurrency: null },
  ],
  ...overrides,
});

/** Wires the static Sequelize models used by the service to in-memory fakes. */
function setup(context, { journal = original(), existingReversal = null, closedPeriod = null } = {}) {
  const created = { journal: null, lines: null };
  const db = { transaction: async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) };
  const settings = { findByPk: async () => ({ mappings: {}, functionalCurrency: 'IDR' }) };
  context.mock.method(AccountingPeriod, 'findOne', async () => closedPeriod);
  context.mock.method(AccountingAccount, 'findAll', async () => [{ id: 'rent' }, { id: 'cash' }]);
  context.mock.method(AccountingJournal, 'findOne', async () => existingReversal);
  context.mock.method(AccountingJournal, 'findByPk', async (id) => {
    if (id === 'j1') return journal;
    return { ...created.journal, id, lines: created.lines.map((line) => ({ ...line, account: { code: line.accountId, name: line.accountId } })) };
  });
  context.mock.method(AccountingJournal, 'create', async (values) => { created.journal = values; return { id: 'rev-1' }; });
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => { created.lines = lines; return lines; });
  const service = createAccountingService({ db, cashFlowModels: { AccountingAccount, AccountingOpenItem: {}, AccountingSetting: settings } });
  return { service, created };
}

test('reverses a manual journal by swapping every debit and credit', async (context) => {
  const { service, created } = setup(context);
  const result = await service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Salah input' }, 'admin-1', null);
  assert.equal(result.id, 'rev-1');
  assert.equal(created.journal.sourceType, 'journal_reversal');
  assert.equal(created.journal.sourceId, 'j1');
  assert.equal(created.journal.branchId, BRANCH);
  assert.equal(created.journal.entryDate, '2026-12-31');
  assert.match(created.journal.description, /^Pembalik: Biaya sewa Desember \| Alasan: Salah input$/);
  assert.deepEqual(created.lines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'rent', debit: '0.00', credit: '1500000.00' },
    { accountId: 'cash', debit: '1500000.00', credit: '0.00' },
  ]);
});

test('keeps the foreign-currency amounts and exchange rate of the original journal', async (context) => {
  const { service, created } = setup(context, { journal: original({
    currencyCode: 'USD', exchangeRate: '15000.00000000',
    lines: [
      { accountId: 'rent', debit: '150000.00', credit: '0.00', currencyDebit: '10.00', currencyCredit: '0.00' },
      { accountId: 'cash', debit: '0.00', credit: '150000.00', currencyDebit: '0.00', currencyCredit: '10.00' },
    ],
  }) });
  await service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Salah kurs' }, 'admin-1', null);
  assert.equal(created.journal.currencyCode, 'USD');
  assert.deepEqual(created.lines.map(({ debit, credit, currencyDebit, currencyCredit }) => ({ debit, credit, currencyDebit, currencyCredit })), [
    { debit: '0.00', credit: '150000.00', currencyDebit: '0.00', currencyCredit: '10.00' },
    { debit: '150000.00', credit: '0.00', currencyDebit: '10.00', currencyCredit: '0.00' },
  ]);
});

test('refuses to reverse journals posted by other modules', async (context) => {
  const { service } = setup(context, { journal: original({ sourceType: 'pos_sale', sourceId: 'sale-1' }) });
  await assert.rejects(service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Coba' }, 'admin-1'), { code: 'JOURNAL_NOT_REVERSIBLE' });
});

test('refuses to reverse a reversal or a journal that was already reversed', async (context) => {
  const asReversal = setup(context, { journal: original({ sourceType: 'journal_reversal', sourceId: 'j0' }) });
  await assert.rejects(asReversal.service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Lagi' }, 'admin-1'), { code: 'JOURNAL_IS_REVERSAL' });
  context.mock.restoreAll();
  const reversed = setup(context, { existingReversal: { id: 'rev-0' } });
  await assert.rejects(reversed.service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Lagi' }, 'admin-1'), { code: 'JOURNAL_ALREADY_REVERSED' });
});

test('rejects a reversal dated before the original, in a closed period, or outside the user branches', async (context) => {
  const early = setup(context);
  await assert.rejects(early.service.reverseJournal('j1', { entryDate: '2026-12-01', reason: 'Mundur' }, 'admin-1'), { code: 'REVERSAL_DATE_BEFORE_ORIGINAL' });
  context.mock.restoreAll();
  const closed = setup(context, { closedPeriod: { id: 'p-dec' } });
  await assert.rejects(closed.service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Tutup' }, 'admin-1'), { code: 'ACCOUNTING_PERIOD_CLOSED' });
  context.mock.restoreAll();
  const otherBranch = setup(context);
  await assert.rejects(otherBranch.service.reverseJournal('j1', { entryDate: '2026-12-31', reason: 'Cabang' }, 'admin-1', ['b2']), { code: 'JOURNAL_NOT_FOUND' });
});
