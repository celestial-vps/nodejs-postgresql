import test from 'node:test';
import assert from 'node:assert/strict';
import { createBranchBudgetService } from '../src/services/branch-budget-service.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

const branchId = '00000000-0000-4000-8000-000000000001';

test('branch budget saves a monthly amount for an active branch and records the actor', async () => {
  let saved;
  const service = createBranchBudgetService({
    db: {
      async transaction(callback) {
        return callback({ LOCK: { UPDATE: 'UPDATE' } });
      }
    },
    branchModel: { async findByPk(id) { return id === branchId ? { id, active: true } : null; } },
    budgetModel: {
      async findOrCreate(options) {
        saved = options.defaults;
        return [saved, true];
      }
    },
    idGenerator: () => '00000000-0000-4000-8000-000000000002'
  });

  await service.save({
    branchId,
    month: '2026-12',
    category: 'utilities',
    budgetAmount: '125000.5',
    notes: '  Anggaran bulanan  '
  }, '00000000-0000-4000-8000-000000000003');

  assert.equal(saved.budgetMonth, '2026-12-01');
  assert.equal(saved.budgetAmount, '125000.50');
  assert.equal(saved.notes, 'Anggaran bulanan');
  assert.equal(saved.createdBy, '00000000-0000-4000-8000-000000000003');
});

test('branch budget endpoints reject invalid month, category, and amount', () => {
  const valid = {
    branchId,
    month: '2026-12',
    category: 'rent',
    budgetAmount: '500000'
  };
  assert.ok(requestSchemas.branchBudgetCreate.validate({ ...valid, month: '2026-13' }).error);
  assert.ok(requestSchemas.branchBudgetCreate.validate({ ...valid, category: 'payroll' }).error);
  assert.ok(requestSchemas.branchBudgetCreate.validate({ ...valid, budgetAmount: '-10' }).error);
});
