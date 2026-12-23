import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { NavigationMenu, RoleNavigationMenu, UserRole } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const MENU_ORDER = [['groupOrder', 'ASC'], ['sortOrder', 'ASC'], ['label', 'ASC']];
const activeRole = (code) => ({ model: UserRole, as: 'role', attributes: ['code'], required: true, where: { active: true, ...(code ? { code } : {}) } });
/** Data access for the navigation menu catalog and role grants. `flag` is one of allowRead/allowCreate/allowUpdate/allowDelete. */
export class NavigationMenuRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }
  /** True when the active role has `flag` on any active menu with one of the paths. */
  async roleHasFlag(roleCode, menuPaths, flag) {
    const count = await RoleNavigationMenu.count({
      where: { [flag]: true },
      include: [
        activeRole(roleCode),
        { model: NavigationMenu, as: 'menu', attributes: [], required: true, where: { active: true, path: { [Op.in]: menuPaths } } }
      ]
    });
    return count > 0;
  }
  async listMenus() {
    const rows = await NavigationMenu.findAll({ attributes: { exclude: ['updatedAt'] }, order: MENU_ORDER });
    return rows.map(plain);
  }
  async listActiveRoleGrants() {
    const rows = await RoleNavigationMenu.findAll({ include: [activeRole()] });
    return rows.map(plain);
  }
  countActiveMenus(menuKeys, transaction) {
    return NavigationMenu.count({ where: { menuKey: { [Op.in]: menuKeys }, active: true }, transaction });
  }
  async replaceRoleGrants(roleId, grants, transaction) {
    await RoleNavigationMenu.destroy({ where: { roleId }, transaction });
    if (grants.length) await RoleNavigationMenu.bulkCreate(grants.map((grant) => ({ ...grant, roleId })), { transaction });
  }
  /** Readable active menus of an active role, in sidebar order. */
  async listReadableMenus(roleCode) {
    const rows = await RoleNavigationMenu.findAll({
      where: { allowRead: true },
      include: [activeRole(roleCode), { model: NavigationMenu, as: 'menu', required: true, where: { active: true } }],
      order: MENU_ORDER.map(([field, direction]) => [{ model: NavigationMenu, as: 'menu' }, field, direction])
    });
    return rows.map(plain);
  }
}
