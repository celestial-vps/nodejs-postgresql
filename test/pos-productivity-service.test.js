import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosProductivityService } from '../src/services/pos-productivity-service.js';
import { posProductivitySchemas } from '../src/dto/pos-productivity-schemas.js';
import {
  CashierShift, PosCommissionCredit, PosCommissionRule, PosShiftChecklistCompletion, PosShiftChecklistTemplate,
  PosTrainingCompletion, PosTrainingPermissionGate, Sale, User
} from '../src/config/models.js';
import { modelInstance } from './support/model-stubs.js';

const unexpectedQuery = async (sql) => { throw new Error(`Unexpected query: ${sql}`); };
/** Model-level stand-in for the checklist upsert: bulkCreate records the row, findOne reads it back. */
function stubChecklistUpsert(t) {
  const writes = [];
  t.mock.method(PosShiftChecklistCompletion, 'bulkCreate', async ([values]) => { writes.push(values); return [values]; });
  t.mock.method(PosShiftChecklistCompletion, 'findOne', async () => modelInstance({ ...writes.at(-1), completedAt: null }));
  return writes;
}

const staffA = '00000000-0000-4000-8000-000000000001';
const staffB = '00000000-0000-4000-8000-000000000002';
const saleId = '00000000-0000-4000-8000-000000000003';
const branchId = '00000000-0000-4000-8000-000000000004';
const ruleId = '00000000-0000-4000-8000-000000000005';

test('completed sale commissions are calculated once and shared by the declared staff percentages', async (t) => {
  const credits = [];
  t.mock.method(Sale, 'findAll', async () => [{ id: saleId, total: '1000.00', status: 'done', createdAt: '2026-12-01T10:00:00Z', branchId }]);
  t.mock.method(PosCommissionRule, 'findAll', async () => [{ id: ruleId, ratePercent: '10.0000' }]);
  t.mock.method(PosCommissionCredit, 'findAll', async () => []);
  t.mock.method(User, 'findAll', async () => [{ id: staffA }, { id: staffB }]);
  t.mock.method(PosCommissionCredit, 'create', async (values) => {
    credits.push(values);
    return modelInstance({ ...values, id: `credit-${credits.length}`, calculatedAt: null });
  });
  const db = { async transaction(callback) { return callback({}); }, query: unexpectedQuery };
  const service = createPosProductivityService({ db });

  const result = await service.calculateCommission({
    saleId,
    branchIds: [branchId],
    allocations: [
      { userId: staffA, sharePercent: 60 },
      { userId: staffB, sharePercent: 40 }
    ]
  }, 'manager-1');

  assert.deepEqual(result.map(({ userId, commissionAmount }) => [userId, commissionAmount]), [
    [staffA, '60.00'],
    [staffB, '40.00']
  ]);
  assert.equal(credits.length, 2);
});

test('commission calculation requires exactly 100 percent shared credit and authorized branch', async () => {
  let queries = 0;
  const service = createPosProductivityService({
    async query() {
      queries += 1;
      return [];
    }
  });
  await assert.rejects(service.calculateCommission({
    saleId,
    branchIds: [branchId],
    allocations: [{ userId: staffA, sharePercent: 90 }]
  }, 'manager-1'), { code: 'INVALID_COMMISSION_SHARES' });
  await assert.rejects(service.saveTargets({
    branchId,
    targetDate: '2026-12-01',
    hours: [{ hourOfDay: 12, targetAmount: 100 }],
    branchIds: []
  }, 'manager-1'), { code: 'BRANCH_ACCESS_DENIED' });
  assert.equal(queries, 0);
});

test('training permission gates block users without a current completion', async (t) => {
  t.mock.method(PosTrainingPermissionGate, 'findAll', async () => [{ trainingKey: 'checkout-basics', title: 'Checkout basics' }]);
  t.mock.method(PosTrainingCompletion, 'findAll', async () => []);
  const service = createPosProductivityService({ db: { query: unexpectedQuery } });
  await assert.rejects(service.assertPermissionTrained(staffA, 'pos.sale.checkout'), {
    code: 'POS_TRAINING_REQUIRED',
    status: 403
  });
});

test('training permission without an active gate remains available', async (t) => {
  t.mock.method(PosTrainingPermissionGate, 'findAll', async () => []);
  const service = createPosProductivityService({ db: { query: unexpectedQuery } });
  assert.deepEqual(await service.assertPermissionTrained(staffA, 'pos.sale.checkout'), {
    permissionKey: 'pos.sale.checkout',
    required: false,
    completed: true,
    trainingKey: null
  });
});

test('checkout audit outcomes must agree with the recorded checklist', async () => {
  const service = createPosProductivityService({
    db: {
      async query() {
        throw new Error('Database should not be reached for inconsistent audit findings');
      }
    }
  });
  await assert.rejects(service.reviewCheckoutAudit('audit-1', {
    status: 'passed',
    checklist: [{ item: 'Receipt provided', passed: false }],
    findings: null
  }, staffA, null), { code: 'CHECKLIST_STATUS_MISMATCH' });
  await assert.rejects(service.reviewCheckoutAudit('audit-1', {
    status: 'failed',
    checklist: [{ item: 'Receipt provided', passed: true }],
    findings: 'Receipt missing'
  }, staffA, null), { code: 'CHECKLIST_STATUS_MISMATCH' });
});

test('shift checklist completion records every template item against the cashier shift and its branch', async (t) => {
  const shiftId = '00000000-0000-4000-8000-000000000006';
  const templateId = '00000000-0000-4000-8000-000000000007';
  t.mock.method(CashierShift, 'findAll', async () => [{ id: shiftId, userId: staffA, branchId, status: 'open' }]);
  t.mock.method(PosShiftChecklistTemplate, 'findAll', async ({ lock }) => {
    assert.equal(lock, 'SHARE');
    return [{
      id: templateId,
      branchId,
      phase: 'opening',
      version: 2,
      items: [
        { key: 'drawer', label: 'Count drawer', required: true },
        { key: 'terminal', label: 'Check terminal', required: false }
      ]
    }];
  });
  const writes = stubChecklistUpsert(t);
  const db = { async transaction(callback) { return callback({}); }, query: unexpectedQuery };
  const service = createPosProductivityService({ db });
  const result = await service.completeShiftChecklist({
    shiftId,
    templateId,
    branchIds: [branchId],
    actorId: staffA,
    items: [
      { itemKey: 'drawer', completed: true },
      { itemKey: 'terminal', completed: false, note: 'Awaiting replacement' }
    ]
  });

  assert.equal(result.phase, 'opening');
  assert.equal(result.completedItems, 1);
  assert.equal(result.totalItems, 2);
  assert.equal(writes.length, 2);
  assert.ok(writes.every((item) => item.shiftId === shiftId && item.branchId === branchId && item.templateVersion === 2));
  assert.equal(writes[0].completedBy, staffA);
  assert.equal(writes[1].completedBy, null);
});

test('shift checklist submission rejects missing template items and cross-branch shifts', async (t) => {
  const shiftId = '00000000-0000-4000-8000-000000000006';
  t.mock.method(CashierShift, 'findAll', async () => [{ id: shiftId, userId: staffA, branchId, status: 'open' }]);
  t.mock.method(PosShiftChecklistTemplate, 'findAll', async () => (
    [{ id: 'template-1', phase: 'closing', version: 1, items: [{ key: 'safe', label: 'Secure safe', required: true }] }]
  ));
  const writes = stubChecklistUpsert(t);
  const db = { async transaction(callback) { return callback({}); }, query: unexpectedQuery };
  const service = createPosProductivityService({ db });
  await assert.rejects(service.completeShiftChecklist({
    shiftId, templateId: 'template-1', actorId: staffA, branchIds: [branchId],
    items: [{ itemKey: 'other', completed: true }]
  }), { code: 'SHIFT_CHECKLIST_ITEMS_MISMATCH' });
  await assert.rejects(service.completeShiftChecklist({
    shiftId, templateId: 'template-1', actorId: staffA, branchIds: [],
    items: [{ itemKey: 'safe', completed: true }]
  }), { code: 'BRANCH_ACCESS_DENIED' });
  assert.equal(writes.length, 0);
});

test('shift checklist compliance report covers opening and completed closing shifts by branch-local date', async () => {
  let queryOptions;
  const service = createPosProductivityService({
    db: {
      async query(sql, options) {
        queryOptions = { sql, replacements: options.replacements };
        return [];
      }
    }
  });
  await service.getShiftChecklistCompliance({
    branchId,
    branchIds: [branchId],
    phase: 'closing',
    from: new Date('2026-12-01T00:00:00Z'),
    to: new Date('2026-12-07T00:00:00Z')
  });
  assert.match(queryOptions.sql, /cs\.closed_at/);
  assert.match(queryOptions.sql, /timezone\(b\.timezone/);
  assert.match(queryOptions.sql, /pos_shift_checklist_completions/);
  assert.equal(queryOptions.replacements.branchId, branchId);
  assert.equal(queryOptions.replacements.phase, 'closing');
});

test('productivity request schemas reject incomplete target hours and out-of-range sampling', () => {
  assert.ok(posProductivitySchemas.targets.validate({
    branchId,
    targetDate: '2026-12-01',
    hours: [{ hourOfDay: 24, targetAmount: 100 }]
  }).error);
  assert.ok(posProductivitySchemas.checkoutAuditSample.validate({
    branchId,
    from: '2026-12-01T00:00:00Z',
    to: '2026-12-02T00:00:00Z',
    samplingRate: 1.5
  }).error);
  assert.ok(posProductivitySchemas.commissionCalculate.validate({
    saleId,
    allocations: [{ userId: staffA, sharePercent: 60 }, { userId: staffA, sharePercent: 40 }]
  }).error);
  assert.ok(posProductivitySchemas.permissionKey.validate({ permissionKey: 'pos.sale.checkout' }).error === undefined);
  assert.ok(posProductivitySchemas.checkoutAuditReview.validate({
    status: 'failed',
    checklist: [{ item: 'Receipt provided', passed: false }]
  }).error);
  assert.ok(posProductivitySchemas.shiftChecklistTemplate.validate({
    branchId,
    phase: 'opening',
    code: 'opening-v1',
    title: 'Opening',
    items: [{ key: 'drawer', label: 'Count drawer', required: true }]
  }).error === undefined);
  assert.ok(posProductivitySchemas.shiftChecklistCompletion.validate({
    templateId: '00000000-0000-4000-8000-000000000007',
    items: [{ itemKey: 'drawer', completed: true }]
  }).error === undefined);
  assert.ok(posProductivitySchemas.shiftChecklistComplianceList.validate({
    from: '2026-12-01',
    to: '2026-12-02',
    phase: 'opening'
  }).error === undefined);
});
