import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosOperationalControlsService } from '../src/services/pos-operational-controls-service.js';
import { posOperationalControlsSchemas } from '../src/dto/pos-operational-controls-schemas.js';

test('imprest fund replenishment must restore the exact fixed float', async () => {
  const updates = [];
  const db = {
    async transaction(callback) {
      return callback({});
    },
    async query(sql, options = {}) {
      if (sql.includes('SELECT id, fixed_float')) {
        return [{ id: 'fund-1', fixed_float: '100.00', balance: '80.00', active: true }];
      }
      updates.push({ sql, options });
      return [{ id: 'fund-1' }];
    }
  };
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
  assert.equal(updates.length, 2);
});

test('bank CSV import stores matching results without updating source transactions', async () => {
  const inserts = [];
  const db = {
    async transaction(callback) {
      return callback({});
    },
    async query(sql, options = {}) {
      if (sql.includes('INSERT INTO pos_bank_statement_imports')) return [{ id: 'import-1' }];
      if (sql.includes('FROM sales') || sql.includes('FROM accounting_open_items')) return [];
      inserts.push(sql);
      return [];
    }
  };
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
  assert.equal(inserts.length, 2);
  assert.ok(inserts.some((sql) => sql.includes('INSERT INTO pos_bank_statement_rows')));
  assert.ok(inserts.every((sql) => !/UPDATE (sales|accounting_open_items)/i.test(sql)));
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
