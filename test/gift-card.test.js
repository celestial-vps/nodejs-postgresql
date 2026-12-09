import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGiftCardService } from '../src/services/gift-card-service.js';

test('gift card issuance returns a one-time code and posts its liability entry', async () => {
  let cardRecord;
  let transactionRecord;
  let journalInput;
  const service = createGiftCardService({
    db: {
      async transaction(callback) {
        return callback({ LOCK: { UPDATE: 'UPDATE' } });
      }
    },
    giftCardModel: {
      async create(values) {
        cardRecord = values;
        return { get: () => ({ ...values, createdAt: new Date().toISOString() }) };
      }
    },
    transactionModel: {
      async create(values) { transactionRecord = values; return values; }
    },
    customerModel: { async findByPk() { return { active: true }; } },
    accounting: {
      async postGiftCardIssueJournal(input) { journalInput = input; }
    }
  });

  const issued = await service.issue({
    amount: '25000.00',
    customerId: '00000000-0000-4000-8000-000000000001',
    paymentMethod: 'qris',
    createdBy: '00000000-0000-4000-8000-000000000002'
  });

  assert.match(issued.code, /^[A-F0-9]{40}$/);
  assert.equal(issued.balance, '25000.00');
  assert.equal('codeHash' in issued, false);
  assert.equal(cardRecord.codeHash, createHash('sha256').update(issued.code).digest('hex'));
  assert.equal(transactionRecord.transactionType, 'issue');
  assert.equal(journalInput.amount, '25000.00');
  assert.equal(journalInput.paymentMethod, 'qris');
});

test('gift card lookup exposes only redeemable balance without the stored code hash', async () => {
  const code = 'B'.repeat(40);
  const history = [{ id: 'txn-1', transactionType: 'issue', amount: '100.00', balanceAfter: '100.00' }];
  let lookupHash;
  const service = createGiftCardService({
    giftCardModel: {
      async findOne(options) {
        lookupHash = options.where.codeHash;
        return {
          id: 'card-1',
          codeHash: lookupHash,
          lastFour: code.slice(-4),
          balance: '100.00',
          status: 'active',
          expiresAt: null,
          get: () => ({
            id: 'card-1',
            codeHash: lookupHash,
            lastFour: code.slice(-4),
            balance: '100.00',
            status: 'active',
            expiresAt: null,
            transactions: history
          })
        };
      }
    }
  });

  const result = await service.lookup(code.toLowerCase());

  assert.equal(lookupHash, createHash('sha256').update(code).digest('hex'));
  assert.equal(result.balance, '100.00');
  assert.equal(result.transactions, undefined);
  assert.equal('codeHash' in result, false);
});
