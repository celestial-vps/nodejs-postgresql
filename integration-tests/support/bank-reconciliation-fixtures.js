// Fixture data for bank reconciliation matching: a bank account with journal lines around a statement date and a saved
// reconciliation whose first line is already matched. Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import { AccountingAccount, AccountingBankReconciliation, AccountingBankReconciliationLine, AccountingJournal, AccountingJournalLine } from '../../src/config/models.js';

export async function createBankReconciliationFixtures(userId, transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const account = (suffix) => AccountingAccount.create({ code: `6${key}${suffix}`, name: `IT Bank ${suffix}`, type: 'asset', normalBalance: 'debit' }, options);
  const [bank, other] = [await account('1'), await account('2')];
  const line = async (entryDate, debit, credit, accountRow = bank) => {
    const journal = await AccountingJournal.create({ entryDate, description: `IT ${entryDate} ${debit}-${credit}` }, options);
    return AccountingJournalLine.create({ journalId: journal.id, accountId: accountRow.id, debit, credit }, options);
  };
  const exact = await line('2091-03-10', 100, 0);
  const nearby = await line('2091-03-12', 100, 0);
  const tooFar = await line('2091-03-14', 100, 0);
  const outgoing = await line('2091-03-09', 0, 100);
  await line('2091-03-10', 100, 0, other);
  const reconciliation = await AccountingBankReconciliation.create({
    id: randomUUID(), accountId: bank.id, statementReference: `IT-${key}`, statementDate: '2091-03-31', lineCount: 2, matchedCount: 1, reviewCount: 1, createdBy: userId
  }, options);
  const statementLine = (values) => AccountingBankReconciliationLine.create({ id: randomUUID(), reconciliationId: reconciliation.id, description: 'IT mutasi', ...values }, options);
  const matched = await statementLine({ transactionDate: '2091-03-10', direction: 'in', amount: 100, journalLineId: exact.id, matchStatus: 'matched', matchedBy: userId, matchedAt: new Date() });
  const open = await statementLine({ transactionDate: '2091-03-11', direction: 'in', amount: 100, matchStatus: 'ambiguous' });
  return { bank, other, exact, nearby, tooFar, outgoing, reconciliation, matched, open };
}
