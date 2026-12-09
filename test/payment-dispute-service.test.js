import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaymentDisputeService } from '../src/services/payment-dispute-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

const actorId = '00000000-0000-4000-8000-000000000001';
const saleId = '00000000-0000-4000-8000-000000000002';
const disputeId = '00000000-0000-4000-8000-000000000003';
const transaction = { LOCK: { SHARE: 'SHARE', UPDATE: 'UPDATE' } };
const db = { transaction: (work) => work(transaction) };

function createModels(initialStatus = 'open') {
  const events = [];
  const dispute = {
    id: disputeId,
    status: initialStatus,
    async update(values) { Object.assign(this, values); }
  };
  return {
    events,
    dispute,
    models: {
      Sale: { async findByPk() { return { id: saleId }; } },
      PaymentDispute: {
        async create(values) { Object.assign(dispute, values); return dispute; },
        async findByPk() { return dispute; }
      },
      PaymentDisputeEvent: {
        async create(values) { events.push(values); return values; }
      }
    }
  };
}

test('payment dispute creation records payment evidence and an audit event', async () => {
  const { models, events } = createModels();
  const service = createPaymentDisputeService({ db, models });
  const result = await service.create({
    saleId,
    paymentReference: 'pay-123',
    providerReference: 'provider-456',
    paymentMethod: 'qris',
    amount: '1250.00',
    reason: 'Customer reported duplicate charge',
    evidenceSummary: 'Provider transaction ID and cashier receipt are attached to case file.',
    responseDueAt: '2026-12-20T00:00:00.000Z'
  }, actorId);

  assert.equal(result.paymentReference, 'pay-123');
  assert.equal(result.status, 'open');
  assert.equal(events[0].eventType, 'created');
  assert.equal(events[0].note, 'Provider transaction ID and cashier receipt are attached to case file.');
});

test('payment dispute outcome requires a note and becomes immutable after resolution', async () => {
  const { models, dispute, events } = createModels('submitted');
  const service = createPaymentDisputeService({ db, models });

  await assert.rejects(
    service.changeStatus({ id: disputeId, status: 'won' }, actorId),
    (error) => error.code === 'RESOLUTION_NOTE_REQUIRED'
  );
  const result = await service.changeStatus({
    id: disputeId,
    status: 'won',
    resolutionNote: 'Provider accepted the submitted receipt.'
  }, actorId);

  assert.equal(result.status, 'won');
  assert.ok(result.resolvedAt);
  assert.equal(events.at(-1).previousStatus, 'submitted');
  await assert.rejects(
    service.changeStatus({ id: disputeId, status: 'lost', resolutionNote: 'Reopened' }, actorId),
    (error) => error.code === 'INVALID_DISPUTE_TRANSITION'
  );
});

test('dispute request schemas require complete evidence and resolution notes', () => {
  const creation = requestSchemas.posPaymentDisputeCreate.validate({
    paymentReference: 'pay-123',
    paymentMethod: 'qris',
    amount: '500.00',
    reason: 'Duplicate payment',
    evidenceSummary: 'Receipt reference R-123',
    responseDueAt: '2026-12-20T00:00:00.000Z'
  });
  assert.equal(creation.error, undefined);
  const status = requestSchemas.posPaymentDisputeStatus.validate({ status: 'lost' });
  assert.ok(status.error);
});
