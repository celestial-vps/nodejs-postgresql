import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountingOpenItem, PosBankStatementImport, PosBankStatementRow, PosCashFund, PosCashFundTransaction, Sale, SaleReturn
} from '../src/config/models.js';
import { createPosOperationalControlsService } from '../src/services/pos-operational-controls-service.js';
import { fakeTransactionalDb, modelInstance } from './support/model-stubs.js';
import { posOperationalControlsSchemas } from '../src/dto/pos-operational-controls-schemas.js';

test('imprest fund replenishment must restore the exact fixed float', async (t) => {
  const db = fakeTransactionalDb(async (sql) => { throw new Error(`Unexpected query: ${sql}`); });
  t.mock.method(PosCashFund, 'findAll', async ({ lock }) => {
    assert.equal(lock, true);
    return [{ id: 'fund-1', fixed_float: '100.00', balance: '80.00', active: true }];
  });
  const balanceUpdate = t.mock.method(PosCashFund, 'update', async () => [1, [modelInstance({ id: 'fund-1' })]]);
  const ledger = t.mock.method(PosCashFundTransaction, 'create', async (values) => values);
  const service = createPosOperationalControlsService({ db });

  await assert.rejects(service.postCashFundTransaction({
    fundId: 'fund-1',
    transactionType: 'replenish',
    amount: '19.99',
    reference: 'TOPUP-1',
    description: 'Replenishment'
  }, 'admin-1'), { code: 'CASH_FUND_IMPREST_MISMATCH' });

  const result = await service.postCashFundTransaction({
    fundId: 'fund-1',
    transactionType: 'replenish',
    amount: '20.00',
    reference: 'TOPUP-1',
    description: 'Replenishment'
  }, 'admin-1');
  assert.equal(result.balance, '100.00');
  assert.equal(balanceUpdate.mock.callCount(), 1);
  assert.equal(balanceUpdate.mock.calls[0].arguments[0].balance, '100.00');
  assert.equal(ledger.mock.callCount(), 1);
  assert.equal(ledger.mock.calls[0].arguments[1].transaction, db.testTransaction);
});

test('bank CSV import stores matching results without updating source transactions', async (t) => {
  const db = fakeTransactionalDb(async (sql) => { throw new Error(`Unexpected query: ${sql}`); });
  t.mock.method(PosBankStatementImport, 'findOrCreate', async () => [{ id: 'import-1' }, true]);
  for (const model of [Sale, AccountingOpenItem, SaleReturn]) t.mock.method(model, 'findAll', async () => []);
  const sourceUpdates = [Sale, AccountingOpenItem].map((model) => t.mock.method(model, 'update', async () => [0]));
  const rows = t.mock.method(PosBankStatementRow, 'create', async (values) => values);
  const counts = t.mock.method(PosBankStatementImport, 'update', async () => [1]);
  const service = createPosOperationalControlsService({ db });

  const result = await service.importBankStatement({
    accountLabel: 'Bank Utama',
    statementReference: 'ST-2026-01',
    csv: 'transaction_date,reference,direction,amount,description\n2026-12-01,REF-1,credit,125.00,"Penjualan, cabang A"\n',
    actorId: 'admin-1'
  });

  assert.deepEqual(result, {
    id: 'import-1',
    accountLabel: 'Bank Utama',
    statementReference: 'ST-2026-01',
    rowCount: 1,
    matchedCount: 0,
    unmatchedCount: 1
  });
  assert.equal(rows.mock.callCount(), 1);
  assert.equal(rows.mock.calls[0].arguments[0].importId, 'import-1');
  assert.deepEqual(counts.mock.calls[0].arguments[0], { matchedCount: 0, unmatchedCount: 1 });
  assert.ok(sourceUpdates.every((update) => update.mock.callCount() === 0), 'source transactions stay untouched');
});

test('rejects malformed or oversized bank CSV input', async () => {
  const service = createPosOperationalControlsService({
    async transaction(callback) {
      return callback({});
    },
    async query() {
      throw new Error('Database should not be reached for invalid CSV');
    }
  });

  await assert.rejects(service.importBankStatement({
    accountLabel: 'Bank',
    statementReference: 'ST-1',
    csv: 'reference,amount\nX,10\n',
    actorId: 'admin-1'
  }), { code: 'INVALID_BANK_CSV' });
});

test('validates handoff destination and pickup slot ranges', () => {
  assert.ok(posOperationalControlsSchemas.cashHandoffCreate.validate({
    amount: 100,
    toUserId: '00000000-0000-4000-8000-000000000001',
    safeReference: 'SAFE-1'
  }).error);
  assert.ok(posOperationalControlsSchemas.pickupSlotCreate.validate({
    warehouseId: '00000000-0000-4000-8000-000000000001',
    startsAt: '2026-12-10T10:00:00Z',
    endsAt: '2026-12-10T09:00:00Z',
    capacity: 4
  }).error);
});
