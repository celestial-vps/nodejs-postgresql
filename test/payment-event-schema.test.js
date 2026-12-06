import assert from 'node:assert/strict';
import test from 'node:test';
import { requestSchemas } from '../src/dto/request-schemas.js';

test('payment event schema accepts the outbox payment payload', () => {
  const result = requestSchemas.paymentEvent.validate({
    eventId: '94dde989-55ce-46a3-8767-595e9773b3e5',
    saleId: 'f533d58c-9447-454c-a7e0-35287ceb1d86',
    amount: '12.00',
    currency: 'IDR'
  });

  assert.ifError(result.error);
  assert.equal(result.value.amount, '12.00');
  assert.equal(result.value.currency, 'IDR');
});

test('payment event schema rejects unsupported currencies', () => {
  const result = requestSchemas.paymentEvent.validate({
    eventId: '94dde989-55ce-46a3-8767-595e9773b3e5',
    saleId: 'f533d58c-9447-454c-a7e0-35287ceb1d86',
    amount: '12.00',
    currency: 'USD'
  });

  assert.ok(result.error);
});
