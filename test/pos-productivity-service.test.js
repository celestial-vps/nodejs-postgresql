import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosProductivityService } from '../src/services/pos-productivity-service.js';
import { posProductivitySchemas } from '../src/dto/pos-productivity-schemas.js';

const staffA = '00000000-0000-4000-8000-000000000001';
const staffB = '00000000-0000-4000-8000-000000000002';
const saleId = '00000000-0000-4000-8000-000000000003';
const branchId = '00000000-0000-4000-8000-000000000004';
const ruleId = '00000000-0000-4000-8000-000000000005';

test('completed sale commissions are calculated once and shared by the declared staff percentages', async () => {
  const credits = [];
  const db = {
    async transaction(callback) {
      return callback({});
    },
    async query(sql, { replacements = {} } = {}) {
      if (sql.includes('FROM sales s JOIN inventory_warehouses')) {
        return [{ id: saleId, total: '1000.00', status: 'done', createdAt: '2026-12-01T10:00:00Z', branchId }];
      }
      if (sql.includes('FROM pos_commission_rules')) return [{ id: ruleId, ratePercent: '10.0000' }];
      if (sql.includes('SELECT id FROM pos_commission_credits')) return [];
      if (sql.includes('SELECT id FROM users')) return [{ id: staffA }, { id: staffB }];
      if (sql.includes('INSERT INTO pos_commission_credits')) {
        const row = {
          id: `credit-${credits.length + 1}`,
          userId: replacements.userId,
          sharePercent: replacements.sharePercent,
          commissionAmount: replacements.commissionAmount
        };
        credits.push(row);
        return [row];
      }
      return [];
    }
  };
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

test('training permission gates block users without a current completion', async () => {
  const service = createPosProductivityService({
    db: {
      async query(sql) {
        if (sql.includes('FROM pos_training_permission_gates')) {
          return [{ trainingKey: 'checkout-basics', title: 'Checkout basics', completed: false }];
        }
        return [];
      }
    }
  });
  await assert.rejects(service.assertPermissionTrained(staffA, 'pos.sale.checkout'), {
    code: 'POS_TRAINING_REQUIRED',
    status: 403
  });
});

test('training permission without an active gate remains available', async () => {
  const service = createPosProductivityService({
    db: {
      async query() {
        return [];
      }
    }
  });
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

test('shift checklist completion records every template item against the cashier shift and its branch', async () => {
  const writes = [];
  const shiftId = '00000000-0000-4000-8000-000000000006';
  const templateId = '00000000-0000-4000-8000-000000000007';
  const db = {
    async transaction(callback) {
      return callback({});
    },
    async query(sql, { replacements = {} } = {}) {
      if (sql.includes('FROM cashier_shifts cs')) {
        return [{ id: shiftId, userId: staffA, branchId, status: 'open' }];
      }
      if (sql.includes('FROM pos_shift_checklist_templates') && sql.includes('FOR SHARE')) {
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
      }
      if (sql.includes('INSERT INTO pos_shift_checklist_completions')) {
        const row = {
          shiftId: replacements.shiftId,
          branchId: replacements.branchId,
          templateId: replacements.templateId,
          templateVersion: replacements.templateVersion,
          phase: replacements.phase,
          itemKey: replacements.itemKey,
          completed: replacements.completed,
          completedBy: replacements.completedBy
        };
        writes.push(row);
        return [row];
      }
      return [];
    }
  };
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

test('shift checklist submission rejects missing template items and cross-branch shifts', async () => {
  let inserted = 0;
  const shiftId = '00000000-0000-4000-8000-000000000006';
  const db = {
    async transaction(callback) {
      return callback({});
    },
    async query(sql) {
      if (sql.includes('FROM cashier_shifts cs')) {
        return [{ id: shiftId, userId: staffA, branchId, status: 'open' }];
      }
      if (sql.includes('FROM pos_shift_checklist_templates') && sql.includes('FOR SHARE')) {
        return [{ id: 'template-1', phase: 'closing', version: 1, items: [{ key: 'safe', label: 'Secure safe', required: true }] }];
      }
      if (sql.includes('INSERT INTO pos_shift_checklist_completions')) inserted += 1;
      return [];
    }
  };
  const service = createPosProductivityService({ db });
  await assert.rejects(service.completeShiftChecklist({
    shiftId, templateId: 'template-1', actorId: staffA, branchIds: [branchId],
    items: [{ itemKey: 'other', completed: true }]
  }), { code: 'SHIFT_CHECKLIST_ITEMS_MISMATCH' });
  await assert.rejects(service.completeShiftChecklist({
    shiftId, templateId: 'template-1', actorId: staffA, branchIds: [],
    items: [{ itemKey: 'safe', completed: true }]
  }), { code: 'BRANCH_ACCESS_DENIED' });
  assert.equal(inserted, 0);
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
