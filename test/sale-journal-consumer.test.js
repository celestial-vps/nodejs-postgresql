import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaleJournalHandler } from '../src/services/sale-journal-consumer.js';
import { NonRetryableMessageError } from '../src/services/kafka-dead-letter.js';
import { OUTBOX_EVENT_TOPICS, SALE_COMPLETED_TOPIC } from '../src/config/kafka.js';
import { SALE_COMPLETED_EVENT } from '../src/services/payment-service.js';

const SALE_ID = '0a8f9b82-513b-4858-a460-499b952b5f0a';
const transaction = { id: 'tx-1' };

function setup(sale) {
  const posted = [];
  const handle = createSaleJournalHandler({
    transactions: { run: (work) => work(transaction) },
    saleRepository: { findById: async (id, tx) => { assert.equal(tx, transaction); return sale && { ...sale, id }; } },
    accountingPoster: async (postedSale, tx) => { assert.equal(tx, transaction); posted.push(postedSale.id); }
  });
  return { handle, posted };
}

test('the sale completed outbox event is routed to the accounting topic', () => {
  assert.equal(OUTBOX_EVENT_TOPICS[SALE_COMPLETED_EVENT], SALE_COMPLETED_TOPIC);
});

test('a completed sale gets its journal posted in one transaction', async () => {
  const { handle, posted } = setup({ status: 'done' });
  assert.deepEqual(await handle(JSON.stringify({ eventId: 'e1', saleId: SALE_ID })), { status: 'posted' });
  assert.deepEqual(posted, [SALE_ID]);
});

test('a sale that is not done is skipped without posting', async () => {
  const { handle, posted } = setup({ status: 'failed' });
  assert.deepEqual(await handle(JSON.stringify({ saleId: SALE_ID })), { status: 'skipped', reason: 'sale is failed' });
  assert.deepEqual(posted, []);
});

test('malformed events and unknown sales are not retried', async () => {
  const { handle } = setup(null);
  await assert.rejects(handle('{not json'), NonRetryableMessageError);
  await assert.rejects(handle(JSON.stringify({ saleId: 'not-a-uuid' })), NonRetryableMessageError);
  await assert.rejects(handle(JSON.stringify({ saleId: SALE_ID })), NonRetryableMessageError);
});

test('accounting errors such as a closed period propagate so they are retried and then dead-lettered', async () => {
  const handle = createSaleJournalHandler({
    transactions: { run: (work) => work(transaction) },
    saleRepository: { findById: async (id) => ({ id, status: 'done' }) },
    accountingPoster: async () => { throw Object.assign(new Error('Tanggal jurnal berada pada periode yang sudah ditutup'), { code: 'ACCOUNTING_PERIOD_CLOSED' }); }
  });
  await assert.rejects(handle(JSON.stringify({ saleId: SALE_ID })), (error) => error.code === 'ACCOUNTING_PERIOD_CLOSED'
    && !(error instanceof NonRetryableMessageError));
});
