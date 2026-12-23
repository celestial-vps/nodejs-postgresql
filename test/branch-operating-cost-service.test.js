import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createBranchOperatingCostService } from '../src/services/branch-operating-cost-service.js';
import { BranchOperatingCostRepository } from '../src/repositories/branch-operating-cost-repository.js';
import { requestSchemas } from '../src/dto/request-schemas.js';

const branchId = '00000000-0000-4000-8000-000000000001';

test('branch operating expenses validate active branches and retain category and actor', async () => {
  let created;
  const service = createBranchOperatingCostService({
    branchModel: { async findByPk(id) { return id === branchId ? { active: true } : null; } },
    expenseModel: { async create(values) { created = values; return values; } },
    idGenerator: () => '00000000-0000-4000-8000-000000000002'
  });

  await service.create({
    branchId,
    category: 'utilities',
    description: '  Tagihan listrik  ',
    amount: 125000.5,
    expenseDate: '2026-12-01',
    reference: '  INV-1  ',
    notes: '  Meter bulanan  '
  }, '00000000-0000-4000-8000-000000000003');

  assert.equal(created.description, 'Tagihan listrik');
  assert.equal(created.amount, '125000.50');
  assert.equal(created.reference, 'INV-1');
  assert.equal(created.createdBy, '00000000-0000-4000-8000-000000000003');
});

test('branch operating expense lists are branch/date/category filtered and paginated', async () => {
  let query;
  const service = createBranchOperatingCostService({
    branchModel: {},
    expenseModel: {
      async findAndCountAll(input) {
        query = input;
        return { rows: [{ get: () => ({ id: 'expense-1' }) }], count: 21 };
      }
    }
  });

  const result = await service.list({
    page: 2,
    limit: 10,
    branchId,
    category: 'rent',
    from: '2026-12-01',
    to: '2026-12-31'
  });

  assert.equal(query.where.branchId, branchId);
  assert.equal(query.where.category, 'rent');
  assert.equal(query.where.expenseDate[Op.gte], '2026-12-01');
  assert.equal(query.where.expenseDate[Op.lte], '2026-12-31');
  assert.equal(query.offset, 10);
  assert.equal(result.pagination.totalPages, 3);
});

test('branch operating expense trend aggregates by month, branch, and category', async (t) => {
  const statement = t.mock.method(BranchOperatingCostRepository.prototype, 'statement', async () => (
    [{ branchId, category: 'rent', month: '2026-12', entryCount: 2, total: '300.00' }]
  ));
  const service = createBranchOperatingCostService({
    db: { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } },
    branchModel: {},
    expenseModel: {}
  });
  const trends = await service.trends({ from: '2026-12-01', to: '2026-12-31', branchId });
  assert.deepEqual(statement.mock.calls[0].arguments[0], { from: '2026-12-01', to: '2026-12-31', branchId, branchIds: null });
  assert.equal(trends[0].entryCount, 2);
  assert.equal(trends[0].total, 300);
});
test('branch operating expense schemas reject invalid amounts and reversed dates', () => {
  assert.ok(requestSchemas.branchOperatingCostCreate.validate({
    branchId,
    category: 'rent',
    description: 'Sewa',
    amount: 0,
    expenseDate: '2026-12-01'
  }).error);
  assert.ok(requestSchemas.branchOperatingCostTrends.validate({
    from: '2026-12-31',
    to: '2026-12-01'
  }).error);
});
