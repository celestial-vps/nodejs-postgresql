import test from 'node:test';
import assert from 'node:assert/strict';
import { UserRole } from '../src/config/models.js';
import { requestSchemas } from '../src/dto/request-schemas.js';
import { authorizePermission } from '../src/middleware/auth.js';

function runMiddleware(middleware, request) {
  return new Promise((resolve, reject) => {
    middleware(request, {}, (error) => error ? reject(error) : resolve());
  });
}

test('permission authorization allows admin without a role permission lookup', async (context) => {
  context.mock.method(UserRole, 'findOne', async () => {
    throw new Error('Admin access must not query role permissions');
  });

  await runMiddleware(authorizePermission('inventory.approvals.view'), { user: { role: 'admin' } });
});

test('permission authorization checks active role permissions and grants approval view to approvers', async (context) => {
  let lookup;
  context.mock.method(UserRole, 'findOne', async (options) => {
    lookup = options;
    return { permissions: ['inventory.approvals.decide'] };
  });

  const request = { user: { role: 'warehouse_manager' } };
  await runMiddleware(authorizePermission('inventory.approvals.view'), request);

  assert.deepEqual(lookup, {
    where: { code: 'warehouse_manager', active: true },
    attributes: ['permissions']
  });
});

test('permission authorization rejects roles without the requested permission', async (context) => {
  context.mock.method(UserRole, 'findOne', async () => ({ permissions: [] }));

  await assert.rejects(
    runMiddleware(authorizePermission('inventory.approvals.decide'), {
      user: { role: 'report_viewer' }
    }),
    { status: 403, code: 'FORBIDDEN' }
  );
});

test('role permission schemas accept supported permissions and reject unknown or duplicate values', () => {
  assert.equal(requestSchemas.userRoleCreate.validate({
    code: 'stock_approver',
    name: 'Stock Approver',
    permissions: ['inventory.approvals.decide']
  }).error, undefined);
  assert.equal(requestSchemas.userRoleUpdate.validate({
    permissions: ['inventory.approvals.view', 'inventory.approvals.decide']
  }).error, undefined);
  assert.ok(requestSchemas.userRoleUpdate.validate({
    permissions: ['system.superuser']
  }).error);
  assert.ok(requestSchemas.userRoleUpdate.validate({
    permissions: ['inventory.approvals.view', 'inventory.approvals.view']
  }).error);
});
