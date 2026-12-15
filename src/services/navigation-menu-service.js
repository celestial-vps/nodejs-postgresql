import { sequelize } from '../config/database.js';

export async function listMenusForRole(roleCode) {
  const [rows] = await sequelize.query(`
    SELECT menu.menu_key AS "menuKey", menu.label, menu.path, menu.icon,
      menu.group_key AS "groupKey", menu.group_label AS "groupLabel",
      menu.group_order AS "groupOrder", menu.sort_order AS "sortOrder",
      menu.collapsible
    FROM navigation_menus menu
    JOIN role_navigation_menus role_menu ON role_menu.menu_key = menu.menu_key
    JOIN user_roles role ON role.id = role_menu.role_id
    WHERE role.code = :roleCode AND role.active = true AND menu.active = true
    ORDER BY menu.group_order, menu.sort_order, menu.label
  `, { replacements: { roleCode } });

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
    group.items.push({ menuKey: row.menuKey, label: row.label, path: row.path, icon: row.icon });
  }
  return [...groups.values()];
}
