// Runs the sale-operations, SSO, support knowledge and support ticket repositories against the migrated schema.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  PosSaleInternalNote, SsoLoginResult, SsoLoginState, SupportKnowledgeArticle, SupportTicket, SupportTicketEvent, SupportTicketMessage,
  SupportTicketRead
} from '../src/config/models.js';
import { SaleOperationsRepository } from '../src/repositories/sale-operations-repository.js';
import { SsoRepository } from '../src/repositories/sso-repository.js';
import { SupportKnowledgeRepository } from '../src/repositories/support-knowledge-repository.js';
import { SupportTicketRepository } from '../src/repositories/support-ticket-repository.js';
import { createSale, createUser, deleteFixtures } from './helpers.js';

const KEY = `IT-${randomUUID().slice(0, 8)}`;
let admin; let customer;
const tickets = [];
const articles = [];
const sales = [];

before(async () => {
  admin = await createUser('admin');
  customer = await createUser('customer');
});
after(async () => {
  await SupportTicketEvent.destroy({ where: { ticketId: tickets } });
  await SupportTicketRead.destroy({ where: { ticketId: tickets } });
  await SupportTicketMessage.destroy({ where: { ticketId: tickets } });
  await SupportTicket.destroy({ where: { id: tickets } });
  await SupportKnowledgeArticle.destroy({ where: { id: articles } });
  await PosSaleInternalNote.destroy({ where: { saleId: sales } });
  await deleteFixtures();
  await sequelize.close();
});

test('sale operations: shift lookup, notes and handoff insert shape', async () => {
  const repository = new SaleOperationsRepository();
  await sequelize.transaction(async (transaction) => {
    assert.deepEqual(await repository.handoffCashierShifts2({ toShiftId: randomUUID() }, transaction), []);
  });
  assert.deepEqual(await repository.addNote({ id: randomUUID(), saleId: randomUUID(), note: 'x', actorId: admin.id }), []);
  const saleId = await createSale(admin.id);
  sales.push(saleId);
  const [note] = await repository.addNote({ id: randomUUID(), saleId, note: 'IT catatan', actorId: admin.id });
  assert.equal(note.saleId, saleId);
  const [listed] = await repository.listNotes({ saleId });
  assert.equal(listed.createdByName, admin.name);
});

test('SSO states and exchange codes are consumed exactly once', async () => {
  const repository = new SsoRepository();
  const stateHash = randomUUID().replace(/-/g, '').padEnd(64, '0');
  assert.deepEqual(await repository.beginInsertSsoLoginStates({ stateHash, provider: 'google', nonce: 'n-1' }), [[], { rowCount: 1 }]);
  const states = await Promise.all([1, 2].map(() => repository.completeDeleteSsoLoginStates({ stateHash, provider: 'google' })));
  assert.deepEqual(states.map((rows) => rows.length).sort(), [0, 1]);
  assert.deepEqual(states.find((rows) => rows.length)[0], { nonce: 'n-1' });

  const hash = randomUUID().replace(/-/g, '').padEnd(64, '1');
  await repository.completeInsertSsoLoginResults({ hash, result: 'cipher' });
  assert.deepEqual(await repository.exchange({ hash }), [{ encrypted_result: 'cipher' }]);
  assert.deepEqual(await repository.exchange({ hash }), []);
  await SsoLoginState.destroy({ where: { stateHash } });
  await SsoLoginResult.destroy({ where: { codeHash: hash } });
});

test('support knowledge articles: create, list, filter, publish, delete', async () => {
  const repository = new SupportKnowledgeRepository();
  const id = randomUUID();
  articles.push(id);
  const created = await repository.create({ id, title: `${KEY} Retur`, summary: 'Ringkas', content: 'Isi', category: 'IT', tags: ['retur'], status: 'draft', authorId: admin.id });
  assert.equal(created.publishedAt, null);
  assert.equal(await repository.findById(id), null);
  assert.equal((await repository.findById(id, { includeDraft: true })).authorName, admin.name);
  const published = await repository.update(id, { status: 'published' });
  assert.ok(published.publishedAt instanceof Date);
  const again = await repository.update(id, { title: `${KEY} Retur 2`, status: 'published' });
  assert.equal(again.publishedAt.getTime(), published.publishedAt.getTime(), 'republishing keeps the first publication time');
  const { data, total } = await repository.list({ isAdmin: false, search: KEY, category: 'IT', tag: 'retur', limit: 10, offset: 0 });
  assert.equal(total, 1);
  assert.equal(data[0].authorName, admin.name);
  assert.ok((await repository.listCategories({ isAdmin: false })).includes('IT'));
  assert.equal(await repository.delete(id), true);
  assert.equal(await repository.delete(id), false);
});

test('support tickets: create, messages, status, assignment, events, reads and SLA claim', async () => {
  const repository = new SupportTicketRepository();
  const id = randomUUID();
  tickets.push(id);
  const ticket = await repository.create({ id, requesterId: customer.id, subject: `${KEY} Tiket`, message: 'Halo', messageId: randomUUID() });
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.messages[0].authorId, customer.id);
  const reply = await repository.addMessage({ id: randomUUID(), ticketId: id, authorId: customer.id, message: 'Tambahan', isAdmin: false });
  assert.equal(reply.blocked, false);
  assert.ok((await repository.findTicket(id)).responseDueAt instanceof Date);
  assert.equal((await repository.listMessages(id)).length, 2);
  assert.equal((await repository.listMessages(id))[0].authorName, customer.name);
  assert.equal(await repository.findAttachment(id, 'none.png'), null);

  assert.equal((await repository.updateStatus(id, 'resolved')).status, 'resolved');
  await repository.addMessage({ id: randomUUID(), ticketId: id, authorId: admin.id, message: 'Balasan', isAdmin: true });
  const reopened = await repository.findTicket(id);
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.responseDueAt, null);

  const assigned = await repository.assign(id, admin.id, admin.id);
  assert.equal(assigned.assignedTo, admin.id);
  await repository.recordStatusEvent(id, admin.id, 'open', 'in_progress');
  await repository.recordSlaEvent(id);
  const events = await repository.listEvents(id);
  assert.deepEqual(events.map((event) => event.eventType).sort(), ['assigned', 'sla_overdue', 'status_changed']);
  assert.deepEqual(events.find((event) => event.eventType === 'assigned').details, { previousAssigneeId: null, assignedTo: admin.id });

  const firstRead = await repository.markRead(id, customer.id);
  assert.ok(firstRead.readAt instanceof Date);
  await repository.markRead(id, customer.id);
  assert.equal(await SupportTicketRead.count({ where: { ticketId: id } }), 1);
  assert.ok((await repository.getLastReadByOther(id, admin.id)) instanceof Date);
  assert.equal(await repository.getLastReadByOther(id, customer.id), null);
  assert.ok((await repository.listAgents()).some((agent) => agent.id === admin.id));
  assert.ok((await repository.listRequesters()).some((requester) => requester.id === customer.id));

  await SupportTicket.update({ responseDueAt: new Date(Date.now() - 60000), slaNotifiedAt: null }, { where: { id } });
  const now = new Date();
  const claimed = await repository.claimOverdue(now);
  assert.ok(claimed.some((row) => row.id === id));
  assert.equal((await repository.claimOverdue(now)).some((row) => row.id === id), false);

  const contactId = randomUUID();
  tickets.push(contactId);
  const conversation = await repository.createContactConversation({ id: contactId, requesterId: customer.id, authorId: admin.id, subject: `${KEY} Chat`, message: 'Hai', messageId: randomUUID() });
  assert.equal(conversation.assignedTo, admin.id);
  assert.ok(Array.isArray(await repository.listChatContacts({ search: '', userId: admin.id })));
  assert.ok((await repository.list({ userId: admin.id, isAdmin: true, status: 'all', limit: 10, offset: 0, search: KEY })).total >= 2);
});
