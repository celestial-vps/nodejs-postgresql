import assert from 'node:assert/strict';
import test from 'node:test';
import { requestSchemas } from '../src/dto/request-schemas.js';
import { createStoreOperationsService } from '../src/services/store-operations-service.js';

function harness({ counts = {}, journals = [], checklistStatus = 'draft' } = {}) {
  const checklist = {
    id: 'checklist-1',
    warehouseId: 'warehouse-1',
    periodType: 'month',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    checks: { cashReviewed: true, stockReviewed: true, purchasesReviewed: true, journalsReviewed: true },
    status: checklistStatus,
    update: async (values) => Object.assign(checklist, values)
  };
  const models = {
    AccountingJournal: { findAll: async () => journals },
    CashierShift: {
      count: async ({ where }) => where.status === 'open'
        ? counts.openShifts ?? 0
        : counts.unreconciledShifts ?? 0
    },
    Equipment: { findByPk: async () => ({ id: 'equipment-1', active: true, status: 'maintenance', update: async () => {} }) },
    EquipmentMaintenanceLog: {},
    InventoryApproval: { count: async () => counts.pendingApprovals ?? 0 },
    InventoryWarehouse: {
      findByPk: async () => ({ id: 'warehouse-1', name: 'Cabang Utama', active: true }),
      findAll: async () => [{ id: 'warehouse-1', name: 'Cabang Utama' }]
    },
    PurchaseOrder: { count: async () => counts.openPurchaseOrders ?? 0 },
    StoreBranchTask: {},
    StoreCloseChecklist: {
      findByPk: async () => checklist,
      findOne: async () => checklistStatus === 'completed' ? checklist : null
    },
    StoreIncident: {},
    StoreWasteEntry: {},
    User: {}
  };
  const service = createStoreOperationsService({
    models,
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    now: () => new Date('2026-12-01T10:00:00.000Z')
  });
  return { service, checklist };
}

test('monthly checklist cannot complete while operational reconciliation has blockers', async () => {
  const { service, checklist } = harness({ counts: { unreconciledShifts: 1 } });

  await assert.rejects(service.completeChecklist(checklist.id, 'admin-1'), {
    code: 'CHECKLIST_NOT_READY'
  });
  assert.equal(checklist.status, 'draft');
});

test('monthly checklist completes only after manual reviews and automatic checks pass', async () => {
  const { service, checklist } = harness();

  const result = await service.completeChecklist(checklist.id, 'admin-1');

  assert.equal(result.status, 'completed');
  assert.equal(result.completedBy, 'admin-1');
  assert.equal(result.completedAt.toISOString(), '2026-12-01T10:00:00.000Z');
});

test('accounting close requires a completed monthly checklist for every active branch', async () => {
  const { service } = harness();
  await assert.rejects(service.assertAccountingPeriodReady({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  }), { code: 'STORE_CHECKLIST_REQUIRED' });
});

test('accounting close rejects ranges that are not a complete calendar month', async () => {
  const { service } = harness({ checklistStatus: 'completed' });
  await assert.rejects(service.assertAccountingPeriodReady({
    startDate: '2026-11-01',
    endDate: '2026-11-29'
  }), { code: 'MONTHLY_CHECKLIST_REQUIRED' });
});

test('accounting close rechecks automatic controls after a checklist was completed', async () => {
  const { service } = harness({
    checklistStatus: 'completed',
    counts: { openPurchaseOrders: 1 }
  });
  await assert.rejects(service.assertAccountingPeriodReady({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  }), { code: 'STORE_CHECKLIST_NOT_READY' });
});

test('documented cash variance can be acknowledged and still pass the monthly close gate', async () => {
  const { service, checklist } = harness({
    checklistStatus: 'completed',
    counts: { unreconciledShifts: 1 }
  });
  checklist.notes = 'Selisih sudah diverifikasi dan disetujui manajer.';

  await service.assertAccountingPeriodReady({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  });
});

test('checklist request accepts only complete monthly periods and complete review flags', () => {
  const valid = requestSchemas.storeOperationsChecklistSave.validate({
    warehouseId: '00000000-0000-4000-8000-000000000001',
    periodType: 'month',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    checks: {
      cashReviewed: true,
      stockReviewed: true,
      purchasesReviewed: true,
      journalsReviewed: true
    }
  });
  const invalid = requestSchemas.storeOperationsChecklistSave.validate({
    warehouseId: '00000000-0000-4000-8000-000000000001',
    periodType: 'month',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-29',
    checks: { stockReviewed: true, purchasesReviewed: true, journalsReviewed: true }
  });

  assert.equal(valid.error, undefined);
  assert.ok(invalid.error);
});
