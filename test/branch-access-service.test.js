import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { createBranchAccessService } from '../src/services/branch-access-service.js';

const branch = { id: 'branch-1', active: true };
const warehouse = { id: 'warehouse-1', branchId: branch.id, active: true, branch };

function createService({ warehouseRow = warehouse, assigned = true, saleRow = { id: 'sale-1', warehouseId: 'warehouse-1' } } = {}) {
  return createBranchAccessService({
    warehouseModel: { findByPk: async () => warehouseRow },
    branchModel: {},
    assignmentModel: { findOne: async () => assigned ? { userId: 'user-1' } : null },
    saleModel: { findByPk: async () => saleRow }
  });
}

test('allows an active user assignment to its branch warehouse', async () => {
  const service = createService();
  await assert.doesNotReject(() =>
    service.assertUserCanAccessWarehouse({ id: 'user-1', role: 'kasir' }, 'warehouse-1')
  );
});

test('rejects a warehouse outside the assigned branch', async () => {
  const service = createService({ assigned: false });
  await assert.rejects(
    service.assertUserCanAccessWarehouse({ id: 'user-1', role: 'kasir' }, 'warehouse-1'),
    { code: 'BRANCH_ACCESS_DENIED', status: 403 }
  );
});

test('rejects an unspecified warehouse for branch-scoped users but bypasses checks for admin', async () => {
  const service = createService();
  await assert.rejects(
    service.assertUserCanAccessWarehouse({ id: 'user-1', role: 'kasir' }, undefined),
    { code: 'WAREHOUSE_REQUIRED', status: 400 }
  );
  await assert.doesNotReject(() =>
    service.assertUserCanAccessWarehouse({ id: 'admin-1', role: 'admin' }, undefined)
  );
});

test('rejects warehouses attached to an inactive branch', async () => {
  const service = createService({
    warehouseRow: { ...warehouse, branch: { ...branch, active: false } }
  });
  await assert.rejects(
    service.assertUserCanAccessWarehouse({ id: 'user-1', role: 'kasir' }, 'warehouse-1'),
    { code: 'WAREHOUSE_NOT_FOUND', status: 404 }
  );
});

test('restricts sale details and void requests to the assigned warehouse branch', async () => {
  const service = createService();
  await assert.doesNotReject(() =>
    service.assertUserCanAccessSale({ id: 'user-1', role: 'kasir' }, 'sale-1')
  );
  const denied = createService({ assigned: false });
  await assert.rejects(
    denied.assertUserCanAccessSale({ id: 'user-1', role: 'kasir' }, 'sale-1'),
    { code: 'BRANCH_ACCESS_DENIED', status: 403 }
  );
});

test('lists only active assigned branches and treats admins as unscoped', async () => {
  const service = createBranchAccessService({
    assignmentModel: {
      async findAll() {
        return [{ branchId: 'branch-1' }, { branchId: 'branch-2' }];
      }
    },
    branchModel: {
      async findAll({ where }) {
        assert.deepEqual(where.id[Op.in], ['branch-1', 'branch-2']);
        assert.equal(where.active, true);
        return [{ id: 'branch-1' }];
      }
    }
  });

  assert.deepEqual(await service.listUserBranchIds({ id: 'user-1', role: 'kasir' }), ['branch-1']);
  assert.equal(await service.listUserBranchIds({ id: 'admin-1', role: 'admin' }), null);
});
