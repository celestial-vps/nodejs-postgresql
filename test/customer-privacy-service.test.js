import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Customer, CustomerAddress, CustomerOrderDraft, CustomerOrderSchedule, CustomerPrivacyRequest,
  CustomerPrivacyRetentionAction, CustomerPrivacyRetentionPolicy, CustomerReturnRequest,
  CustomerStoreCreditTransaction, CustomerMarketingPreference, LoyaltyRewardRedemption, LoyaltyTransaction, PosGiftCard,
  ProductWarrantyClaim, Sale, SaleItem, SaleReturn, SupportTicket, SupportTicketMessage
} from '../src/config/models.js';
import { createCustomerPrivacyService } from '../src/services/customer-privacy-service.js';
import { customerPrivacySchemas } from '../src/dto/customer-privacy-schemas.js';
import { fakeTransactionalDb, modelInstance } from './support/model-stubs.js';

const user = { id: 'user-1', role: 'customer' };
const customer = { id: 'customer-1', storeCreditBalance: '0.00', loyaltyPoints: 0 };
const unexpectedQuery = async (sql) => { throw new Error(`Unexpected query: ${sql}`); };

/** The customer lookup every customer-facing operation starts with. */
function stubCustomerLookup(t) {
  t.mock.method(Customer, 'findAll', async ({ where }) => (where.userId === user.id ? [customer] : []));
}

test('creates a privacy request for the authenticated customer', async (t) => {
  stubCustomerLookup(t);
  const created = [];
  t.mock.method(CustomerPrivacyRequest, 'create', async (values) => {
    created.push(values);
    return modelInstance({ ...values, status: 'submitted', decisionNote: null });
  });
  const service = createCustomerPrivacyService({ query: unexpectedQuery });

  const result = await service.createRequest(user, {
    requestType: 'access',
    reason: 'Please provide my data'
  });

  assert.equal(result.status, 'submitted');
  assert.equal(result.requestType, 'access');
  assert.equal(created[0].customerId, customer.id);
  assert.equal(created[0].requesterId, user.id);
});

test('maps duplicate active request constraint violations to a conflict', async (t) => {
  stubCustomerLookup(t);
  t.mock.method(CustomerPrivacyRequest, 'create', async () => {
    const error = new Error('unique violation');
    error.original = { code: '23505' };
    throw error;
  });
  const service = createCustomerPrivacyService({ query: unexpectedQuery });

  await assert.rejects(
    service.createRequest(user, { requestType: 'erasure' }),
    { code: 'PRIVACY_REQUEST_ALREADY_OPEN' }
  );
});

test('does not export customer data before an access request is approved', async (t) => {
  stubCustomerLookup(t);
  t.mock.method(CustomerPrivacyRequest, 'findAll', async () => []);
  const service = createCustomerPrivacyService({ query: unexpectedQuery });

  await assert.rejects(
    service.exportCustomerData(user, 'request-1'),
    { code: 'PRIVACY_EXPORT_NOT_APPROVED' }
  );
});

test('exports customer records and records the export only after data queries succeed', async (t) => {
  const order = [];
  const record = (label, rows = []) => async () => { order.push(label); return rows; };
  t.mock.method(Customer, 'findAll', async ({ where }) => {
    if (where.userId) return [customer];
    order.push('export');
    return [{ id: customer.id }];
  });
  t.mock.method(CustomerPrivacyRequest, 'findAll', async ({ where }) => {
    if (where.requestType === 'access') return [{ id: 'request-1' }];
    order.push('export');
    return [];
  });
  for (const model of [CustomerAddress, Sale, SaleItem, SaleReturn, LoyaltyTransaction, CustomerStoreCreditTransaction,
    CustomerReturnRequest, ProductWarrantyClaim, LoyaltyRewardRedemption, PosGiftCard, CustomerOrderSchedule, CustomerOrderDraft,
    SupportTicket, SupportTicketMessage, CustomerMarketingPreference]) {
    t.mock.method(model, 'findAll', record('export'));
  }
  const service = createCustomerPrivacyService({ query: unexpectedQuery });
  t.mock.method(CustomerPrivacyRequest, 'update', record('audit', [1]));

  const result = await service.exportCustomerData(user, 'request-1');

  assert.ok(result.exportedAt);
  assert.deepEqual(result.profile, { id: customer.id });
  assert.deepEqual(result.saleItems, []);
  assert.deepEqual(result.supportMessages, []);
  assert.equal(order.at(-1), 'audit');
  assert.equal(order.filter((entry) => entry === 'export').length, 17);
});

test('retention candidates stay unavailable until the profile policy is enabled', async (t) => {
  t.mock.method(CustomerPrivacyRetentionPolicy, 'findAll', async () => []);
  const service = createCustomerPrivacyService({ query: unexpectedQuery });

  assert.deepEqual(await service.listRetentionCandidates(), {
    enabled: false,
    retentionDays: null,
    data: [],
    supportContent: { enabled: false, retentionDays: null, data: [] },
    marketingPreferences: { enabled: false, supported: false, data: [] }
  });
});

test('redacts an expired closed support ticket only after explicit review', async (t) => {
  const writes = [];
  const db = fakeTransactionalDb(async (sql) => {
    if (sql.includes('AS eligible')) return [{ eligible: true }];
    throw new Error(`Unexpected query: ${sql}`);
  });
  t.mock.method(CustomerPrivacyRetentionPolicy, 'findAll', async () => [{ retentionDays: 30 }]);
  t.mock.method(SupportTicket, 'findAll', async ({ transaction, lock }) => {
    assert.equal(transaction, db.testTransaction);
    assert.equal(lock, true);
    return [{ id: 'ticket-1', status: 'closed', lastActivity: '2025-01-01T00:00:00.000Z' }];
  });
  t.mock.method(SupportTicket, 'update', async (values, { where, transaction }) => {
    writes.push({ table: 'support_tickets', values, where, transaction });
    return [1];
  });
  t.mock.method(SupportTicketMessage, 'update', async (values, { where, transaction }) => {
    writes.push({ table: 'support_ticket_messages', values, where, transaction });
    return [1];
  });
  t.mock.method(CustomerPrivacyRetentionAction, 'create', async (values, { transaction }) => {
    writes.push({ table: 'customer_privacy_retention_actions', values, transaction });
    return modelInstance({ ...values, id: 'review-1' });
  });
  const service = createCustomerPrivacyService(db);

  const result = await service.redactExpiredSupportTicket('ticket-1', 'admin-1', 'Reviewed retention policy');

  assert.equal(result.redacted, true);
  assert.equal(result.reviewId, 'review-1');
  assert.equal(result.reviewedBy, 'admin-1');
  assert.deepEqual(writes.map((write) => write.table),
    ['support_tickets', 'support_ticket_messages', 'customer_privacy_retention_actions']);
  assert.ok(writes.every((write) => write.transaction === db.testTransaction));
  assert.deepEqual(writes[1].where, { ticketId: 'ticket-1' });
  assert.equal(writes[2].values.reason, 'Reviewed retention policy');
});

test('does not redact an open support ticket even when its retention period has passed', async (t) => {
  t.mock.method(CustomerPrivacyRetentionPolicy, 'findAll', async () => [{ retentionDays: 30 }]);
  t.mock.method(SupportTicket, 'findAll', async () => [{ id: 'ticket-1', status: 'open', lastActivity: '2025-01-01T00:00:00.000Z' }]);
  const update = t.mock.method(SupportTicket, 'update', async () => [1]);
  const service = createCustomerPrivacyService(fakeTransactionalDb(unexpectedQuery));

  await assert.rejects(
    service.redactExpiredSupportTicket('ticket-1', 'admin-1', 'Reviewed retention policy'),
    { code: 'SUPPORT_TICKET_NOT_CLOSED' }
  );
  assert.equal(update.mock.callCount(), 0);
});

test('does not enable retention enforcement for unmodeled marketing preferences', async () => {
  const service = createCustomerPrivacyService({ query: unexpectedQuery });

  await assert.rejects(
    service.upsertRetentionPolicy({
      dataCategory: 'marketing_preferences',
      retentionDays: 365,
      legalBasis: 'Approved retention policy',
      enabled: true,
      updatedBy: 'admin-1'
    }),
    { code: 'RETENTION_CATEGORY_UNSUPPORTED' }
  );
});

test('blocks erasure when store credit or loyalty points remain', async (t) => {
  t.mock.method(CustomerPrivacyRequest, 'findAll', async () => (
    [{ id: 'request-1', customerId: customer.id, requesterId: user.id, requestType: 'erasure', status: 'approved' }]
  ));
  t.mock.method(Customer, 'findAll', async () => [{ storeCreditBalance: '1.00', loyaltyPoints: 0 }]);
  const anonymize = t.mock.method(Customer, 'update', async () => [1]);
  const service = createCustomerPrivacyService(fakeTransactionalDb(unexpectedQuery));

  await assert.rejects(
    service.completeRequest('request-1', 'admin-1'),
    { code: 'PRIVACY_ERASURE_BLOCKED' }
  );
  assert.equal(anonymize.mock.callCount(), 0);
});

test('validates retention candidate page size', () => {
  assert.equal(customerPrivacySchemas.retentionCandidates.validate({ limit: 500 }).error, undefined);
  assert.ok(customerPrivacySchemas.retentionCandidates.validate({ limit: 501 }).error);
});
