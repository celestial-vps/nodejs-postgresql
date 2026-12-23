// Runs the customer privacy repository (raw SQL rewritten as model calls) against the migrated schema.
// Everything runs in one transaction that is rolled back; only the committed fixture users remain for deleteFixtures.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  Customer, CustomerMarketingConsentEvent, CustomerMarketingPreference, SupportTicket, SupportTicketMessage, User
} from '../src/config/models.js';
import { CustomerPrivacyRepository } from '../src/repositories/customer-privacy-repository.js';
import { createUser, deleteFixtures } from './helpers.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('customer privacy repository: requests, erasure writes, export joins and retention candidates', async () => {
  const repository = new CustomerPrivacyRepository();
  const [requester, reviewer] = [await createUser('admin', { name: 'IT Pemohon' }), await createUser('admin', { name: 'IT Peninjau' })];
  await inRolledBackTransaction(async (t) => {
    const customer = await Customer.create({ id: randomUUID(), name: 'IT Pelanggan Privasi', userId: requester.id, email: 'it-privasi@example.test' }, { transaction: t });

    const [erasure] = await repository.createRequest({ id: randomUUID(), customerId: customer.id, requesterId: requester.id, requestType: 'erasure', reason: 'hapus' }, t);
    assert.deepEqual(await repository.reviewRequest({ id: erasure.id, status: 'approved', note: 'ok', reviewerId: reviewer.id }, t).then((rows) => rows.map((row) => row.status)), ['approved']);
    assert.deepEqual(await repository.reviewRequest({ id: erasure.id, status: 'rejected', note: null, reviewerId: reviewer.id }, t), [], 'only submitted requests can be reviewed');
    const [completed] = await repository.statementUpdateCustomerPrivacyRequests({ id: erasure.id, reviewerId: requester.id }, t);
    assert.equal(completed.status, 'completed');
    const [access] = await repository.createRequest({ id: randomUUID(), customerId: customer.id, requesterId: requester.id, requestType: 'access', reason: null }, t);
    await repository.statementUpdateCustomerPrivacyRequests({ id: access.id, reviewerId: reviewer.id }, t);
    const listed = await repository.statementCustomerPrivacyRequests({ limit: 500, offset: 0 }, t);
    const mine = listed.filter((row) => row.customerId === customer.id);
    assert.deepEqual(mine.map((row) => [row.requestType, row.customerName, row.reviewedBy]).sort(),
      [['access', 'IT Pelanggan Privasi', reviewer.id], ['erasure', 'IT Pelanggan Privasi', reviewer.id]],
      'the reviewer recorded at review time is kept on completion');
    assert.deepEqual(await repository.offsetCustomerPrivacyRequests3({ customerId: customer.id }, t), [{ total: 2 }]);
    assert.deepEqual(await repository.statementAccountingOpenItems({ customerId: customer.id }, t), [{ total: 0 }]);

    const ticket = await SupportTicket.create({ id: randomUUID(), requesterId: requester.id, subject: 'IT tiket', status: 'closed' }, { transaction: t });
    await SupportTicketMessage.create({ id: randomUUID(), ticketId: ticket.id, authorId: requester.id, message: 'data pribadi' }, { transaction: t });
    assert.deepEqual((await repository.exportCustomerDataSupportTicketMessages({ userId: requester.id }, t)).map((row) => [row.ticketId, row.message]),
      [[ticket.id, 'data pribadi']]);

    await sequelize.query("UPDATE support_tickets SET updated_at = now() - interval '40 days' WHERE id = :id", { replacements: { id: ticket.id }, transaction: t });
    await sequelize.query("UPDATE customers SET updated_at = now() - interval '40 days' WHERE id = :id", { replacements: { id: customer.id }, transaction: t });
    const tickets = await repository.listRetentionCandidatesSupportTicketMessages({ retentionDays: 30, limit: 500 }, t);
    assert.equal(tickets.find((row) => row.id === ticket.id)?.messageCount, 1);
    assert.ok(!(await repository.listRetentionCandidatesSupportTicketMessages({ retentionDays: 60, limit: 500 }, t)).some((row) => row.id === ticket.id));
    const candidates = await repository.listRetentionCandidatesCustomers({ retentionDays: 30, limit: 500 }, t);
    assert.equal(candidates.find((row) => row.id === customer.id)?.lastSaleAt, null);
    assert.ok(!(await repository.listRetentionCandidatesCustomers({ retentionDays: 60, limit: 500 }, t)).some((row) => row.id === customer.id));
    const [lastActivity] = await repository.statementSupportTickets({ id: ticket.id }, t);
    assert.deepEqual(await repository.statementQuery({ lastActivity: lastActivity.lastActivity, retentionDays: 30 }), [{ eligible: true }]);
    assert.deepEqual(await repository.statementQuery({ lastActivity: lastActivity.lastActivity, retentionDays: 60 }), [{ eligible: false }]);

    await CustomerMarketingPreference.create({ customerId: customer.id, channel: 'email', consent: true }, { transaction: t });
    await CustomerMarketingPreference.create({ customerId: customer.id, channel: 'sms', consent: false }, { transaction: t });
    await CustomerMarketingConsentEvent.create({ customerId: customer.id, channel: 'email', previousConsent: false, newConsent: true }, { transaction: t });
    assert.deepEqual((await repository.exportCustomerDataCustomerMarketingPreferences({ customerId: customer.id }, t)).map((row) => [row.channel, row.newConsent]),
      [['email', true], ['sms', null]]);

    assert.deepEqual(await repository.statementUpdateSupportTicketMessages({ requesterId: requester.id }, t), [[], { rowCount: 1 }]);
    assert.equal((await SupportTicketMessage.findOne({ where: { ticketId: ticket.id }, transaction: t })).message, '[redacted per privacy request]');
    const before = await User.findByPk(requester.id, { transaction: t });
    await repository.statementUpdateUsers({ requesterId: requester.id, anonymizedEmail: `deleted+${requester.id}@privacy.invalid` }, t);
    const after = await User.findByPk(requester.id, { transaction: t });
    assert.deepEqual([after.name, after.email, after.active, after.authVersion],
      ['Pelanggan teranonimkan', `deleted+${requester.id}@privacy.invalid`, false, before.authVersion + 1]);

    await repository.statementInsertCustomerPrivacyRetentionPolicies({ dataCategory: 'support_content', retentionDays: 30, legalBasis: 'awal', enabled: false, updatedBy: reviewer.id }, t);
    const [policy] = await repository.statementInsertCustomerPrivacyRetentionPolicies({ dataCategory: 'support_content', retentionDays: 90, legalBasis: 'kebijakan', enabled: true, updatedBy: reviewer.id }, t);
    assert.deepEqual([policy.dataCategory, policy.retentionDays, policy.legalBasis, policy.enabled], ['support_content', 90, 'kebijakan', true]);
  });
});
