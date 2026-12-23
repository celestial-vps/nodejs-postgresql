// Runs the accounting repository (raw SQL rewritten as model calls) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  AccountingAccount, AccountingJournal, AccountingJournalDraft, AccountingJournalLine, InventoryWarehouse, StoreBranch
} from '../src/config/models.js';
import { AccountingRepository } from '../src/repositories/accounting-repository.js';
import { createSale, createUser, deleteFixtures } from './helpers.js';

const KEY = randomUUID().slice(0, 6).toUpperCase();
const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('accounting repository: drafts, FX rates, revaluation exposures, balances and journal source branches', async () => {
  const repository = new AccountingRepository();
  const actor = await createUser('admin');
  const saleId = await createSale(actor.id, 1000);
  await inRolledBackTransaction(async (transaction) => {
    const options = { transaction };
    const account = (suffix, type = 'asset', normalBalance = 'debit') => AccountingAccount.create({
      code: `9${KEY}${suffix}`, name: `IT Akun ${suffix}`, type, normalBalance
    }, options);
    const [cash, revenue] = [await account('1'), await account('2', 'revenue', 'credit')];
    const branch = await StoreBranch.create({ code: `IT-${KEY}`, name: 'IT Cabang Akuntansi' }, options);

    const draft = await AccountingJournalDraft.create({ branchId: branch.id, entryDate: '2091-01-05', description: 'IT draft', exchangeRate: 1, createdBy: actor.id }, options);
    assert.deepEqual(await repository.statementInsertAccountingJournalDraftLines({ draftId: draft.id, lines: JSON.stringify([
      { account_id: cash.id, description: 'kas', debit: 100, credit: 0, position: 1 },
      { account_id: revenue.id, description: null, debit: 0, credit: 100, position: 0 }
    ]) }, transaction), [undefined, 2]);
    assert.deepEqual((await repository.listUnpostedJournalDrafts({ draftIds: [draft.id] }, transaction)).map((line) => [line.accountCode, line.debit, line.credit]),
      [[revenue.code, '0.00', '100.00'], [cash.code, '100.00', '0.00']], 'lines come in position order');
    assert.ok((await repository.listUnpostedJournalDrafts2({ branchIds: [branch.id] }, transaction)).some((row) => row.id === draft.id));
    assert.deepEqual(await repository.listUnpostedJournalDrafts2({ branchIds: [randomUUID()] }, transaction), []);
    const [locked] = await repository.postJournalDraftAccountingJournalDrafts({ draftId: draft.id }, transaction);
    assert.deepEqual([locked.branch_id, locked.status], [branch.id, 'draft']);

    const [first] = await repository.statementInsertAccountingFxRates({ id: randomUUID(), currencyCode: 'XTS', effectiveDate: '2091-01-31', rate: 15000, source: 'manual', actorId: actor.id }, transaction);
    const [second] = await repository.statementInsertAccountingFxRates({ id: randomUUID(), currencyCode: 'XTS', effectiveDate: '2091-01-31', rate: 16000, source: 'bank', actorId: actor.id }, transaction);
    assert.deepEqual([second.id, second.functionalUnitsPerUnit, second.source], [first.id, '16000.00000000', 'bank'], 'one rate per currency and day');
    assert.equal((await repository.functionalCurrency({ currencyCode: 'XTS' }, transaction)).length, 1);

    const journal = await AccountingJournal.create({ branchId: branch.id, entryDate: '2091-01-10', description: 'IT USD', currencyCode: 'XTS', exchangeRate: 15000, sourceType: 'pos_sale', sourceId: saleId }, options);
    await AccountingJournalLine.bulkCreate([
      { journalId: journal.id, accountId: cash.id, debit: 150000, credit: 0, currencyDebit: 10, currencyCredit: 0 },
      { journalId: journal.id, accountId: revenue.id, debit: 0, credit: 150000, currencyDebit: 0, currencyCredit: 10 }
    ], options);
    const exposures = (await repository.statementAccountingJournalLines2({ asOf: '2091-12-31', functionalCurrency: 'IDR' }, transaction))
      .filter((row) => [cash.id, revenue.id].includes(row.accountId));
    assert.deepEqual(exposures.map((row) => [row.accountCode, row.currencyCode, row.foreignBalance, row.functionalBalance]).sort(),
      [[cash.code, 'XTS', '10.00', '150000.00'], [revenue.code, 'XTS', '-10.00', '-150000.00']]);
    assert.deepEqual(await repository.statementAccountingJournalLines2({ asOf: '2091-01-09', functionalCurrency: 'IDR' }, transaction)
      .then((rows) => rows.filter((row) => row.accountId === cash.id)), [], 'journals after asOf are left out');
    assert.deepEqual(await repository.statementAccountingJournalLines({ journalId: journal.id }, transaction), [{ total: 0 }]);
    assert.deepEqual(await repository.statementAccountingJournalLines3({ accountIds: [cash.id], asOf: '2091-12-31' }, transaction), [{ balance: '150000.00' }]);
    assert.deepEqual(await repository.statementAccountingJournalLines4({ accountIds: [cash.id], historyStart: '2091-01-01', asOf: '2091-12-31' }, transaction),
      [{ sourceType: 'pos_sale', inflow: '150000.00', outflow: '0.00' }]);
    assert.deepEqual(await repository.statementInsertAccountingFxRevaluationRuns({ id: randomUUID(), asOf: '2091-01-31', journalId: journal.id, rates: '{"XTS":"16000"}', actorId: actor.id }, transaction), [[], { rowCount: 1 }]);

    const warehouse = await InventoryWarehouse.create({ code: `IT-${KEY}`, name: 'IT Gudang Akuntansi', branchId: branch.id }, options);
    await sequelize.query('UPDATE sales SET warehouse_id = :warehouseId WHERE id = :saleId', { replacements: { warehouseId: warehouse.id, saleId }, transaction });
    assert.deepEqual(await repository.findJournalSourceBranch('pos_sale', saleId, transaction), { branchId: branch.id });
    assert.equal(await repository.findJournalSourceBranch('pos_sale', randomUUID(), transaction), null);
    assert.equal(await repository.findJournalSourceBranch('unknown', saleId, transaction), null);
  });
});
