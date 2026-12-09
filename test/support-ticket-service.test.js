import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupportTicketService } from '../src/services/support-ticket-service.js';
import { supportTicketSchemas } from '../src/dto/support-ticket-schemas.js';

const customer = { id: 'customer-1', role: 'customer' };

test('support ticket creation trims content and stores the requester identity', async () => {
  let values;
  const service = createSupportTicketService({
    create: async (input) => { values = input; return input; }
  });

  const ticket = await service.createSupportTicket(customer, {
    subject: '  Pesanan belum diterima  ',
    message: '  Mohon bantu cek pengiriman.  '
  });

  assert.equal(ticket.requesterId, customer.id);
  assert.equal(ticket.subject, 'Pesanan belum diterima');
  assert.equal(values.message, 'Mohon bantu cek pengiriman.');
  assert.notEqual(values.id, values.messageId);
});

test('support ticket creation checks and stores an optional linked article', async () => {
  let created;
  let checkedArticle;
  const service = createSupportTicketService({
    create: async (input) => { created = input; return input; }
  }, {
    getLinkableArticle: async (user, articleId) => { checkedArticle = { user, articleId }; }
  });

  await service.createSupportTicket(customer, {
    subject: 'Need help',
    message: 'Please help.',
    articleId: 'article-1'
  });
  assert.deepEqual(checkedArticle, { user: customer, articleId: 'article-1' });
  assert.equal(created.articleId, 'article-1');
});

test('ticket messages and lists are restricted to the requester unless the user is admin', async () => {
  let listArguments;
  const service = createSupportTicketService({
    list: async (input) => { listArguments = input; return { data: [], total: 0 }; },
    findTicket: async () => ({ id: 'ticket-1', requesterId: 'another-customer' }),
    listMessages: async () => []
  });

  await service.listSupportTickets(customer, { page: 2, limit: 10, status: 'open' });
  assert.equal(listArguments.userId, customer.id);
  assert.equal(listArguments.isAdmin, false);
  assert.equal(listArguments.offset, 10);
  await assert.rejects(
    service.listSupportTicketMessages(customer, 'ticket-1'),
    (error) => error.status === 404
  );
});

test('closed tickets cannot accept new messages', async () => {
  const service = createSupportTicketService({
    addMessage: async () => ({
      ticket: { id: 'ticket-1', requesterId: customer.id, status: 'closed' },
      blocked: true
    })
  });

  await assert.rejects(
    service.addSupportTicketMessage(customer, 'ticket-1', 'Follow up'),
    (error) => error.status === 409
  );
});

test('support ticket request schemas bound and validate input', () => {
  assert.equal(
    supportTicketSchemas.create.validate({ subject: 'Status', message: 'Mohon bantu.' }).error,
    undefined
  );
  assert.ok(supportTicketSchemas.create.validate({ subject: '  ', message: 'x'.repeat(2001) }).error);
});
