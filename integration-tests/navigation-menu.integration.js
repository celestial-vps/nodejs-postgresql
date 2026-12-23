import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/navigation', '../src/routes/navigation-routes.js');
const { assertNavigationCrudAccess } = await import('../src/services/navigation-menu-service.js');
let admin; let cashier; let cashierRoleId; let adminRoleId;

const createMenu = (menuKey, path, { group = 'it-ops', groupOrder = 90, sortOrder = 0, active = true } = {}) => sequelize.query(
  `INSERT INTO navigation_menus(menu_key,label,path,icon,group_key,group_label,group_order,sort_order,collapsible,active)
   VALUES (:menuKey,:label,:path,'',:group,'IT Operasional',:groupOrder,:sortOrder,true,:active)`,
  { replacements: { menuKey, label: `Menu ${menuKey}`, path, group, groupOrder, sortOrder, active } }
);
const cleanup = async () => {
  await sequelize.query("DELETE FROM navigation_menus WHERE menu_key LIKE 'it.%'");
  await deleteFixtures();
};
const save = (roleId, menuAssignments) => app.call('PUT', `/navigation/roles/${roleId}`, { user: admin, body: { menuAssignments } });

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  cashier = await createUser('kasir');
  [{ id: cashierRoleId }, { id: adminRoleId }] = await sequelize.query("SELECT id FROM user_roles WHERE code IN ('kasir','admin') ORDER BY code DESC", { type: 'SELECT' });
  await createMenu('it.products', '/admin/products', { sortOrder: 2 });
  await createMenu('it.stock', '/admin/it-stock', { sortOrder: 1 });
  await createMenu('it.hidden', '/admin/it-hidden', { active: false });
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('role menus are replaced as a whole and shown to the role grouped and ordered', async () => {
  const saved = await save(cashierRoleId, [
    { menuKey: 'it.products', allowRead: true, allowCreate: false, allowUpdate: true, allowDelete: false },
    'it.stock'
  ]);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.roleCode, 'kasir');

  const mine = await app.call('GET', '/navigation/me', { user: cashier });
  assert.equal(mine.status, 200);
  const group = mine.body.data.find((item) => item.groupKey === 'it-ops');
  assert.deepEqual(group.items.map((item) => [item.menuKey, item.allowUpdate]), [['it.stock', false], ['it.products', true]]);
  assert.deepEqual([group.label, group.collapsible], ['IT Operasional', true]);

  assert.equal((await save(cashierRoleId, ['it.stock'])).status, 200);
  const replaced = (await app.call('GET', '/navigation/me', { user: cashier })).body.data.find((item) => item.groupKey === 'it-ops');
  assert.deepEqual(replaced.items.map((item) => item.menuKey), ['it.stock']);

  const catalog = await app.call('GET', '/navigation/catalog', { user: admin });
  const stock = catalog.body.data.find((menu) => menu.menuKey === 'it.stock');
  assert.deepEqual(stock.roleAccess, [{ roleCode: 'kasir', allowRead: true, allowCreate: false, allowUpdate: false, allowDelete: false }]);
  assert.equal(catalog.body.data.find((menu) => menu.menuKey === 'it.hidden').active, false);
});

test('invalid assignments are rejected without changing the current menus', async () => {
  await save(cashierRoleId, ['it.stock']);
  assert.equal((await save(cashierRoleId, ['it.stock', 'it.unknown'])).status, 400);
  assert.equal((await save(cashierRoleId, ['it.hidden'])).status, 400);
  assert.equal((await save(cashierRoleId, ['it.stock', 'it.stock'])).status, 400);
  assert.equal((await save(cashierRoleId, [{ menuKey: 'it.stock', allowRead: 'ya' }])).status, 400);
  assert.equal((await save(adminRoleId, ['it.stock'])).status, 400);
  assert.equal((await save('00000000-0000-4000-8000-000000000000', ['it.stock'])).status, 404);
  const items = (await app.call('GET', '/navigation/me', { user: cashier })).body.data.find((item) => item.groupKey === 'it-ops').items;
  assert.deepEqual(items.map((item) => item.menuKey), ['it.stock']);
});

test('API access follows the CRUD flags of the menu that owns the endpoint', async () => {
  const request = (method) => ({ method, originalUrl: '/api/v1/products/123' });
  await save(cashierRoleId, [{ menuKey: 'it.products', allowRead: true, allowCreate: false, allowUpdate: false, allowDelete: false }]);
  await assert.rejects(assertNavigationCrudAccess(cashier, request('PUT')), { status: 403 });
  await save(cashierRoleId, [{ menuKey: 'it.products', allowRead: true, allowCreate: false, allowUpdate: true, allowDelete: false }]);
  await assertNavigationCrudAccess(cashier, request('PUT'));
  await assertNavigationCrudAccess(admin, request('DELETE'));
  await assertNavigationCrudAccess(cashier, { method: 'POST', originalUrl: '/api/v1/unlisted-module' });
});
