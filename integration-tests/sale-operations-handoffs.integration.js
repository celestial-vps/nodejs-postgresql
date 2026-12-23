// Runs the sale handoff reads of the sale-operations repository (raw SQL rewritten as model queries) against the
// migrated schema. Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { CashierShift, PosSaleHandoff } from '../src/config/models.js';
import { SaleOperationsRepository } from '../src/repositories/sale-operations-repository.js';
import { createUser, deleteFixtures } from './helpers.js';
import { createPosAnalyticsFixtures } from './support/pos-analytics-fixtures.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('sale operations repository: handoff targets, decision lookup, history and pending handoffs', async () => {
  const repository = new SaleOperationsRepository();
  const [user, receiver] = [await createUser('admin'), await createUser('admin', { name: 'IT Kasir Penerima' })];
  await inRolledBackTransaction(async (t) => {
    const f = await createPosAnalyticsFixtures(user.id, t);
    const target = await CashierShift.create({ userId: receiver.id, warehouseId: f.warehouse.id, status: 'open', openingFloat: 0, openedAt: new Date() }, { transaction: t });
    const pending = await PosSaleHandoff.create({ id: randomUUID(), saleId: f.cashSale.id, fromShiftId: f.shift.id, toShiftId: target.id, transferredBy: user.id, reason: 'IT oper', status: 'pending' }, { transaction: t });

    assert.deepEqual((await repository.null({ branchIds: [f.branch.id] }, t)).map((row) => [row.shiftId, row.cashierName, row.branchName]),
      [[target.id, 'IT Kasir Penerima', f.branch.name]], 'only open shifts');
    assert.deepEqual(await repository.null({ branchIds: [randomUUID()] }, t), []);
    const [decision] = await repository.decideHandoff({ handoffId: pending.id }, t);
    assert.deepEqual([decision.status, decision.saleStatus, decision.currentShiftId, decision.targetUserId, decision.targetShiftStatus, decision.branchId],
      ['pending', 'done', f.shift.id, receiver.id, 'open', f.branch.id]);
    const [history] = await repository.handoffHistory({ saleId: f.cashSale.id, branchIds: [f.branch.id] }, t);
    assert.deepEqual([history.fromCashier, history.toCashier, history.transferredByName, history.decidedByName], [user.name, 'IT Kasir Penerima', user.name, null]);
    assert.deepEqual(await repository.handoffHistory({ saleId: f.cashSale.id, branchIds: [randomUUID()] }, t), [], 'a branch list scopes the history');
    const [waiting] = await repository.pendingHandoffs({ userId: receiver.id, branchIds: [f.branch.id] }, t);
    assert.deepEqual([waiting.id, waiting.total, waiting.toCashier, waiting.warehouseName], [pending.id, '270.00', 'IT Kasir Penerima', f.warehouse.name]);
    assert.deepEqual(await repository.pendingHandoffs({ userId: user.id, branchIds: null }, t), []);
  });
});
