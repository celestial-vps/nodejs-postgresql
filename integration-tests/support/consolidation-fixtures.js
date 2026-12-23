// Fixture data for the consolidation reports: two legal entities, branches of the first, posted journals in and out of
// the period, and intercompany eliminations. Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import { AccountingAccount, AccountingIntercompanyElimination, AccountingJournal, AccountingJournalLine, LegalEntity, StoreBranch } from '../../src/config/models.js';

export async function createConsolidationFixtures(userId, transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const entity = (suffix) => LegalEntity.create({ id: randomUUID(), code: `IT-${key}${suffix}`, name: `IT Entitas ${key}${suffix}` }, options);
  const [parent, sister] = [await entity('P'), await entity('S')];
  const branch = (suffix, legalEntityId) => StoreBranch.create({ code: `IT-${key}${suffix}`, name: `IT Cabang ${key}${suffix}`, legalEntityId }, options);
  const [first, second, other] = [await branch('1', parent.id), await branch('2', parent.id), await branch('3', sister.id)];
  const account = (code, type, normalBalance) => AccountingAccount.create({ code: `7${key}${code}`, name: `IT Akun ${code}`, type, normalBalance }, options);
  const [cash, revenue, payable] = [await account('1', 'asset', 'debit'), await account('2', 'revenue', 'credit'), await account('3', 'liability', 'credit')];
  const journal = async (branchRow, entryDate, amount) => {
    const row = await AccountingJournal.create({ branchId: branchRow.id, entryDate, description: 'IT jurnal' }, options);
    await AccountingJournalLine.bulkCreate([
      { journalId: row.id, accountId: cash.id, debit: amount, credit: 0 },
      { journalId: row.id, accountId: revenue.id, debit: 0, credit: amount }
    ], options);
  };
  await journal(first, '2091-03-05', 100.25);
  await journal(second, '2091-03-20', 50);
  await journal(first, '2091-04-01', 999);
  await journal(other, '2091-03-10', 777);
  const elimination = (amount, entryDate, debitAccountId, creditAccountId) => AccountingIntercompanyElimination.create({
    id: randomUUID(), entityId: parent.id, counterpartyEntityId: sister.id, entryDate, reference: `IT-${key}-${entryDate}`, description: 'IT eliminasi',
    amount, debitAccountId, creditAccountId, createdBy: userId
  }, options);
  await elimination(40, '2091-03-15', revenue.id, payable.id);
  await elimination(10.5, '2091-03-16', revenue.id, cash.id);
  await elimination(5, '2091-05-01', revenue.id, cash.id);
  return { parent, sister, first, second, other, cash, revenue, payable, period: { entityId: parent.id, from: '2091-03-01', to: '2091-03-31' } };
}
