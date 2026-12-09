import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerPrivacyService } from '../src/services/customer-privacy-service.js';
import { customerPrivacySchemas } from '../src/dto/customer-privacy-schemas.js';

const user = { id: 'user-1', role: 'customer' };
const customer = { id: 'customer-1', storeCreditBalance: '0.00', loyaltyPoints: 0 };

test('creates a privacy request for the authenticated customer', async () => {
  const calls = [];
  const service = createCustomerPrivacyService({
    async query(sql, options) {
      calls.push({ sql, options });
      if (sql.includes('FROM customers WHERE user_id')) return [customer];
      return [{
        id: 'request-1',
        customerId: customer.id,
        requestType: 'access',
        status: 'submitted',
        reason: 'Please provide my data'
      }];
    }
  });

  const result = await service.createRequest(user, {
    requestType: 'access',
    reason: 'Please provide my data'
  });

  assert.equal(result.status, 'submitted');
  assert.equal(calls[1].options.replacements.customerId, customer.id);
  assert.equal(calls[1].options.replacements.requesterId, user.id);
});

test('maps duplicate active request constraint violations to a conflict', async () => {
  const service = createCustomerPrivacyService({
    async query(sql) {
      if (sql.includes('FROM customers WHERE user_id')) return [customer];
      const error = new Error('unique violation');
      error.original = { code: '23505' };
      throw error;
    }
  });

  await assert.rejects(
    service.createRequest(user, { requestType: 'erasure' }),
    { code: 'PRIVACY_REQUEST_ALREADY_OPEN' }
  );
});

test('does not export customer data before an access request is approved', async () => {
  const service = createCustomerPrivacyService({
    async query(sql) {
      if (sql.includes('FROM customers WHERE user_id')) return [customer];
      return [];
    }
  });

  await assert.rejects(
    service.exportCustomerData(user, 'request-1'),
    { code: 'PRIVACY_EXPORT_NOT_APPROVED' }
  );
});

test('exports customer records and records the export only after data queries succeed', async () => {
  const queryOrder = [];
  const service = createCustomerPrivacyService({
    async query(sql) {
      if (sql.includes('FROM customers WHERE user_id')) return [customer];
      if (sql.includes('FROM customer_privacy_requests') && sql.includes("request_type = 'access'")) {
        return [{ id: 'request-1' }];
      }
      if (sql.includes('UPDATE customer_privacy_requests')) {
        queryOrder.push('audit');
        return [];
      }
      queryOrder.push('export');
      return [];
    }
  });

  const result = await service.exportCustomerData(user, 'request-1');

  assert.ok(result.exportedAt);
  assert.deepEqual(result.saleItems, []);
  assert.deepEqual(result.supportMessages, []);
  assert.equal(queryOrder.at(-1), 'audit');
  assert.equal(queryOrder.filter((entry) => entry === 'export').length, 15);
});

test('retention candidates stay unavailable until the profile policy is enabled', async () => {
  const service = createCustomerPrivacyService({
    async query() {
      return [];
    }
  });

  assert.deepEqual(await service.listRetentionCandidates(), {
    enabled: false,
    retentionDays: null,
    data: [],
    supportContent: { enabled: false, retentionDays: null, data: [] },
    marketingPreferences: { enabled: false, supported: false, data: [] }
  });
});

test('redacts an expired closed support ticket only after explicit review', async () => {
  const statements = [];
  const service = createCustomerPrivacyService({
    transaction: (callback) => callback({}),
    async query(sql) {
      statements.push(sql);
      if (sql.includes('customer_privacy_retention_policies')) return [{ retentionDays: 30 }];
      if (sql.includes('FROM support_tickets WHERE id')) {
        return [{ id: 'ticket-1', status: 'closed', lastActivity: '2025-01-01T00:00:00.000Z' }];
      }
      if (sql.includes('AS eligible')) return [{ eligible: true }];
      if (sql.includes('INSERT INTO customer_privacy_retention_actions')) return [{ id: 'review-1' }];
      return [];
    }
  });

  const result = await service.redactExpiredSupportTicket('ticket-1', 'admin-1', 'Reviewed retention policy');

  assert.equal(result.redacted, true);
  assert.equal(result.reviewedBy, 'admin-1');
  assert.ok(statements.some((sql) => sql.includes('UPDATE support_tickets')));
  assert.ok(statements.some((sql) => sql.includes('UPDATE support_ticket_messages')));
  assert.ok(statements.some((sql) => sql.includes('INSERT INTO customer_privacy_retention_actions')));
});

test('does not redact an open support ticket even when its retention period has passed', async () => {
  const service = createCustomerPrivacyService({
    transaction: (callback) => callback({}),
    async query(sql) {
      if (sql.includes('customer_privacy_retention_policies')) return [{ retentionDays: 30 }];
      if (sql.includes('FROM support_tickets WHERE id')) {
        return [{ id: 'ticket-1', status: 'open', lastActivity: '2025-01-01T00:00:00.000Z' }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  });

  await assert.rejects(
    service.redactExpiredSupportTicket('ticket-1', 'admin-1', 'Reviewed retention policy'),
    { code: 'SUPPORT_TICKET_NOT_CLOSED' }
  );
});

test('does not enable retention enforcement for unmodeled marketing preferences', async () => {
  const service = createCustomerPrivacyService({ async query() { return []; } });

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

test('blocks erasure when store credit or loyalty points remain', async () => {
  const service = createCustomerPrivacyService({
    transaction: (callback) => callback({}),
    async query(sql) {
      if (sql.includes('FROM customer_privacy_requests WHERE id')) {
        return [{ id: 'request-1', customerId: customer.id, requesterId: user.id, requestType: 'erasure', status: 'approved' }];
      }
      if (sql.includes('FROM customers WHERE id')) {
        return [{ storeCreditBalance: '1.00', loyaltyPoints: 0 }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  });

  await assert.rejects(
    service.completeRequest('request-1', 'admin-1'),
    { code: 'PRIVACY_ERASURE_BLOCKED' }
  );
});

test('validates retention candidate page size', () => {
  assert.equal(customerPrivacySchemas.retentionCandidates.validate({ limit: 500 }).error, undefined);
  assert.ok(customerPrivacySchemas.retentionCandidates.validate({ limit: 501 }).error);
});
