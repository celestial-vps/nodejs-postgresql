import test from 'node:test';
import assert from 'node:assert/strict';
import { createSalesExchangeService } from '../src/services/sales-exchange-service.js';

const sourceSaleId = 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c601';
const actorId = 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c602';
const idempotencyKey = 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c603';
const input = {
  return: {
    reason: 'Ukuran tidak sesuai',
    items: [{ saleItemId: 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c604', quantity: 1, restock: true }]
  },
  replacement: {
    items: [{ productId: 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c605', quantity: 1 }],
    paymentMethod: 'cash',
    amountPaid: '0'
  }
};

function makeService({ source = { id: sourceSaleId, status: 'done', customerId: actorId }, refundAmount = '25.00' } = {}) {
  const records = new Map();
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const replacementSaleId = 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c606';
  const replacementSale = { id: replacementSaleId, status: 'done', total: '20.00', storeCreditAmount: '20.00' };
  const saleCreatorCalls = [];
  const returnCalls = [];
  const service = createSalesExchangeService({
    db: { transaction: (callback) => callback(transaction) },
    saleModel: {
      findByPk: async (id) => id === sourceSaleId ? source : id === replacementSaleId ? replacementSale : null
    },
    exchangeModel: {
      findOne: async ({ where }) => records.get(where.idempotencyKey) ?? null,
      create: async (values) => {
        records.set(values.idempotencyKey, values);
        return values;
      }
    },
    returnService: {
      create: async (values) => {
        returnCalls.push(values);
        return { id: 'c5b7f504-8c6e-4be4-a605-a4a0a9c2c607', refundAmount };
      }
    },
    saleCreator: async (values) => {
      saleCreatorCalls.push(values);
      return replacementSale;
    }
  });
  return { service, transaction, replacementSaleId, saleCreatorCalls, returnCalls };
}

test('exchange atomically returns to store credit and limits replacement credit to the refund', async () => {
  const { service, transaction, saleCreatorCalls, returnCalls, replacementSaleId } = makeService();

  const result = await service.create({ sourceSaleId, input, actorId, idempotencyKey });

  assert.equal(returnCalls[0].input.refundPaymentMethod, 'store_credit');
  assert.equal(returnCalls[0].transaction, transaction);
  assert.equal(saleCreatorCalls[0].transaction, transaction);
  assert.equal(saleCreatorCalls[0].input.customerId, actorId);
  assert.equal(saleCreatorCalls[0].input.storeCreditLimit, '25.00');
  assert.equal(result.replacementSaleId, replacementSaleId);
  assert.equal(result.storeCreditUsed, '20.00');
});

test('exchange rejects a source sale without a linked customer before creating a return', async () => {
  const { service, returnCalls } = makeService({ source: { id: sourceSaleId, status: 'done', customerId: null } });

  await assert.rejects(
    service.create({ sourceSaleId, input, actorId, idempotencyKey }),
    { code: 'EXCHANGE_CUSTOMER_REQUIRED' }
  );
  assert.equal(returnCalls.length, 0);
});
