import { NavigationMenuRepository } from '../repositories/navigation-menu-repository.js';
import { AppError } from '../utils/errors.js';
import { NavigationMenuDataRepository } from '../repositories/navigation-menu-data-repository.js';
const dataRepository = new NavigationMenuDataRepository();

const menus = new NavigationMenuRepository();
const ACTION_FLAGS = { allow_read: 'allowRead', allow_create: 'allowCreate', allow_update: 'allowUpdate', allow_delete: 'allowDelete' };

/**
 * Customer self-service endpoints are checked against the customer account menu, like `/customers/me`.
 * Their routes still require authorize('customer') (or admin) and scope data to the signed-in customer.
 */
const CUSTOMER_ACCOUNT_MENU = ['/account/security'];
const selfServiceOr = (pattern, fallback) => (method, path) => (pattern.test(path) ? CUSTOMER_ACCOUNT_MENU : fallback);

const crudMenuRoutes = [
  { prefix: '/api/v1/sales', menuPaths: ['/'] },
  { prefix: '/api/v1/pos/registers', menuPaths: ['/admin/pos/registers'] },
  { prefix: '/api/v1/pos/cashier-drafts', menuPaths: ['/'] },
  { prefix: '/api/v1/pos', menuPaths: ['/'] },
  { prefix: '/api/v1/products', menuPaths: (method) => method === 'GET' ? ['/'] : ['/admin/products'] },
  { prefix: '/api/v1/customers', menuPaths: (method, path) => {
    if (/\/customers\/q$/.test(path)) return ['/'];
    if (/\/customers\/me(?:\/|$)/.test(path)) return ['/account/security'];
    return method === 'GET' ? ['/'] : ['/admin/customers'];
  } },
  { prefix: '/api/v1/users', menuPaths: ['/admin/users'] },
  { prefix: '/api/v1/salesmen', menuPaths: ['/admin/salesmen'] },
  { prefix: '/api/v1/chat', menuPaths: ['/chat'] },
  { prefix: '/api/v1/support', menuPaths: ['/support'] },
  { prefix: '/api/v1/notification-center', menuPaths: ['/notifications'] },
  { prefix: '/api/v1/notifications', menuPaths: ['/notifications'] },
  { prefix: '/api/v1/customer-engagement', menuPaths: (method, path) => (
    /^\/api\/v1\/customer-engagement\/compatibilities(?:\/|$)/.test(path) ? ['/admin/customer-analytics'] : CUSTOMER_ACCOUNT_MENU) },
  { prefix: '/api/v1/crm/campaigns', menuPaths: ['/admin/crm-campaigns'] },
  { prefix: '/api/v1/privacy', menuPaths: selfServiceOr(/^\/api\/v1\/privacy\/me(?:\/|$)/, ['/admin/customer-privacy']) },
  { prefix: '/api/v1/hris-governance', menuPaths: ['/admin/hris/governance'] },
  { prefix: '/api/v1/hris-workforce', menuPaths: ['/admin/hris/workforce'] },
  { prefix: '/api/v1/hris/me', menuPaths: ['/my-hr/attendance'] },
  { prefix: '/api/v1/hris', menuPaths: ['/admin/hris/employees'] },
  { prefix: '/api/v1/accounting', menuPaths: ['/admin/accounting/journals'] },
  // POS/storefront warehouse picker is scoped to the user's branches by the service, so it follows the POS menu.
  { prefix: '/api/v1/inventory', menuPaths: (method, path) => (
    method === 'GET' && path === '/api/v1/inventory/pos/warehouses' ? ['/'] : ['/admin/inventory']) },
  { prefix: '/api/v1/raw-materials', menuPaths: ['/admin/raw-materials'] },
  { prefix: '/api/v1/vendors', menuPaths: ['/admin/vendors'] },
  { prefix: '/api/v1/equipment', menuPaths: ['/admin/equipment'] },
  { prefix: '/api/v1/branches', menuPaths: ['/admin/branches'] },
  { prefix: '/api/v1/production', menuPaths: ['/admin/production'] },
  { prefix: '/api/v1/pos-merchandising', menuPaths: ['/admin/pos-merchandising'] },
  { prefix: '/api/v1/pos/service-orders', menuPaths: ['/admin/pos-service-orders'] },
  { prefix: '/api/v1/pos-productivity', menuPaths: ['/admin/pos-productivity'] },
  { prefix: '/api/v1/loyalty', menuPaths: (method, path) => (
    (method === 'GET' && path === '/api/v1/loyalty/rewards')
    || /^\/api\/v1\/loyalty\/rewards\/[^/]+\/redeem$/.test(path)
    || /^\/api\/v1\/loyalty\/redemptions\/me$/.test(path)
      ? CUSTOMER_ACCOUNT_MENU : ['/admin/pos/loyalty-rewards']) },
  { prefix: '/api/v1/sales-returns', menuPaths: (method, path) => (
    /^\/api\/v1\/sales-returns\/(?:mine|requests\/mine)$/.test(path)
    || (method === 'POST' && /^\/api\/v1\/sales-returns\/requests\/sales\/[^/]+$/.test(path))
    || (method === 'GET' && /^\/api\/v1\/sales-returns\/sales\/[^/]+$/.test(path))
      ? CUSTOMER_ACCOUNT_MENU : ['/admin/sales-returns']) },
  { prefix: '/api/v1/warranty-claims', menuPaths: selfServiceOr(/^\/api\/v1\/warranty-claims\/mine$/, ['/admin/warranty-claims']) },
  { prefix: '/api/v1/store-operations', menuPaths: ['/admin/store-operations'] },
  { prefix: '/api/v1/internal', menuPaths: ['/admin/internal-workflows'] },
  { prefix: '/api/v1/branch-operating-costs', menuPaths: ['/admin/branch-operating-costs'] },
  { prefix: '/api/v1/reports', menuPaths: ['/admin/reports/sales'] },
  { prefix: '/api/v1/business-planning', menuPaths: ['/admin/business-planning'] },
  { prefix: '/api/v1/business-risk', menuPaths: ['/admin/business-risk'] },
  { prefix: '/api/v1/marketplace', menuPaths: ['/admin/marketplace'] },
  { prefix: '/api/v1/integrations', menuPaths: ['/admin/integrations'] },
  { prefix: '/api/v1/user-roles', menuPaths: ['/admin/roles'] },
];

function navigationAction(request, path) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return 'allow_read';
  if (method === 'DELETE') return 'allow_delete';
  if (method === 'PUT' || method === 'PATCH') return 'allow_update';
  if (method !== 'POST') return null;
  if (/\/(?:read|read-all|sync|close|open|cancel|complete|handoff|decision|approval|review|status|assignment|deactivate)(?:\/|$)/i.test(path)) return 'allow_update';
  if (/\/(?:lookup|quote|preview|estimate|search|validate)(?:\/|$)/i.test(path)) return 'allow_read';
  return 'allow_create';
}

export async function assertNavigationCrudAccess(user, request) {
  if (!user || user.role === 'admin') return;
  const fullPath = (request.originalUrl ?? request.url ?? '').split('?')[0];
  const method = request.method.toUpperCase();
  const route = crudMenuRoutes.find(({ prefix }) => fullPath === prefix || fullPath.startsWith(`${prefix}/`));
  if (!route) return;
  const action = navigationAction(request, fullPath);
  if (!action) return;
  const menuPaths = typeof route.menuPaths === 'function' ? route.menuPaths(method, fullPath) : route.menuPaths;
  const roleCode = user.role === 'cashier' ? 'kasir' : user.role;
  if (!await menus.roleHasFlag(roleCode, menuPaths, ACTION_FLAGS[action])) {
    throw new AppError(403, 'MENU_ACTION_FORBIDDEN', `Izin ${action.replace('allow_', '')} tidak tersedia untuk modul ini`);
  }
}

export async function listNavigationCatalog() {
  const [rows, grants] = await Promise.all([menus.listMenus(), menus.listActiveRoleGrants()]);
  const roleCodesByMenu = new Map();
  for (const grant of grants) {
    const codes = roleCodesByMenu.get(grant.menuKey) ?? [];
    codes.push({ roleCode: grant.role.code, allowRead: grant.allowRead,
      allowCreate: grant.allowCreate, allowUpdate: grant.allowUpdate, allowDelete: grant.allowDelete });
    roleCodesByMenu.set(grant.menuKey, codes);
  }
  return rows.map((row) => ({ ...row, roleAccess: roleCodesByMenu.get(row.menuKey) ?? [] }));
}

export async function replaceRoleMenus(roleId, menuAssignments, actor) {
  if (!Array.isArray(menuAssignments)) {
    throw new AppError(400, 'INVALID_MENU_ASSIGNMENTS', 'menuAssignments harus berupa daftar assignment menu');
  }
  const role = await dataRepository.replaceRoleMenusUserRoleFindByPk(roleId);
  if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role tidak ditemukan');
  if (role.code === 'admin') throw new AppError(400, 'ADMIN_MENU_ASSIGNMENT_IMPLICIT', 'Menu administrator selalu memiliki akses penuh');
  const assignments = menuAssignments.map((entry) => typeof entry === 'string'
    ? { menuKey: entry, allowRead: true, allowCreate: false, allowUpdate: false, allowDelete: false }
    : entry);
  const permissionFields = ['allowRead', 'allowCreate', 'allowUpdate', 'allowDelete'];
  if (assignments.some((entry) => !entry || typeof entry.menuKey !== 'string'
    || permissionFields.some((field) => typeof entry[field] !== 'boolean'))) {
    throw new AppError(400, 'INVALID_MENU_ASSIGNMENTS', 'Setiap menu harus memiliki key dan flag akses boolean');
  }
  const assignmentByKey = new Map(assignments.map((entry) => [entry.menuKey, entry]));
  if (assignmentByKey.size !== assignments.length) throw new AppError(400, 'DUPLICATE_MENU_ASSIGNMENT', 'Menu tidak boleh didaftarkan lebih dari sekali');
  const uniqueKeys = [...assignmentByKey.keys()];
  return menus.transaction(async (transaction) => {
    if (uniqueKeys.length && await menus.countActiveMenus(uniqueKeys, transaction) !== uniqueKeys.length) {
      throw new AppError(400, 'UNKNOWN_MENU_KEY', 'Daftar memuat menu yang tidak aktif atau tidak dikenal');
    }
    await menus.replaceRoleGrants(roleId, [...assignmentByKey].map(([menuKey, access]) => ({
      menuKey, allowRead: access.allowRead, allowCreate: access.allowCreate, allowUpdate: access.allowUpdate, allowDelete: access.allowDelete
    })), transaction);
    await dataRepository.replaceRoleMenusAuditLogCreate(actor, roleId, transaction);
    return { roleId, roleCode: role.code, menuAssignments: assignments };
  });
}

export async function listMenusForRole(roleCode) {
  const rows = (await menus.listReadableMenus(roleCode)).map(({ menu, ...grant }) => ({ ...menu, ...grant }));

  const groups = new Map();
  for (const row of rows) {
    let group = groups.get(row.groupKey);
    if (!group) {
      group = {
        groupKey: row.groupKey,
        label: row.groupLabel,
        sortOrder: row.groupOrder,
        collapsible: row.collapsible,
        items: [],
      };
      groups.set(row.groupKey, group);
    }
    group.items.push({ menuKey: row.menuKey, label: row.label, path: row.path, icon: row.icon,
      allowRead: row.allowRead, allowCreate: row.allowCreate,
      allowUpdate: row.allowUpdate, allowDelete: row.allowDelete });
  }
  return [...groups.values()];
}
