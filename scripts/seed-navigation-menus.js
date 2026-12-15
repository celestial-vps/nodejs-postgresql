import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sequelize } from '../src/config/database.js';

const seededRoleCodes = ['admin', 'kasir', 'salesman', 'customer'];
const catalogPath = fileURLToPath(new URL('./navigation-menu-seed.json', import.meta.url));

try {
  await sequelize.authenticate();
  const groups = JSON.parse(await readFile(catalogPath, 'utf8'));
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query(
      'SELECT id, code FROM user_roles WHERE code = ANY(:codes) AND active = true',
      { replacements: { codes: seededRoleCodes }, transaction },
    );
    const rolesByCode = new Map(roles.map((role) => [role.code, role.id]));
    const missingRoles = seededRoleCodes.filter((code) => !rolesByCode.has(code));
    if (missingRoles.length) {
      throw new Error(`Role belum tersedia: ${missingRoles.join(', ')}. Jalankan npm run db:seed-roles terlebih dahulu.`);
    }

    await sequelize.query(`
      DELETE FROM role_navigation_menus assignment
      USING user_roles role
      WHERE assignment.role_id = role.id AND role.code = ANY(:codes)
    `, { replacements: { codes: seededRoleCodes }, transaction });

    for (let groupOrder = 0; groupOrder < groups.length; groupOrder += 1) {
      const group = groups[groupOrder];
      for (let index = 0; index < group.items.length; index += 1) {
        const item = group.items[index];
        await sequelize.query(`
          INSERT INTO navigation_menus
            (menu_key, label, path, icon, group_key, group_label, group_order, sort_order, collapsible, active, updated_at)
          VALUES (:menuKey, :label, :path, :icon, :groupKey, :groupLabel, :groupOrder, :sortOrder, :collapsible, true, now())
          ON CONFLICT (menu_key) DO UPDATE SET
            label = EXCLUDED.label, path = EXCLUDED.path, icon = EXCLUDED.icon,
            group_key = EXCLUDED.group_key, group_label = EXCLUDED.group_label,
            group_order = EXCLUDED.group_order, sort_order = EXCLUDED.sort_order,
            collapsible = EXCLUDED.collapsible, active = true, updated_at = now()
        `, {
          replacements: {
            menuKey: item.menuKey,
            label: item.label,
            path: item.path,
            icon: item.icon,
            groupKey: group.groupKey,
            groupLabel: group.label,
            groupOrder: group.sortOrder ?? groupOrder,
            sortOrder: item.sortOrder ?? index,
            collapsible: group.collapsible === true,
          },
          transaction,
        });

        for (const roleCode of item.roles) {
          const roleId = rolesByCode.get(roleCode);
          if (!roleId) throw new Error(`Menu ${item.menuKey} mengacu ke role yang belum tersedia: ${roleCode}`);
          await sequelize.query(`
            INSERT INTO role_navigation_menus (role_id, menu_key)
            VALUES (:roleId, :menuKey) ON CONFLICT DO NOTHING
          `, { replacements: { roleId, menuKey: item.menuKey }, transaction });
        }
      }
    }
  });
  const menuCount = groups.reduce((total, group) => total + group.items.length, 0);
  console.info(`Menu navigasi seeded: ${menuCount} menu dalam ${groups.length} grup untuk role ${seededRoleCodes.join(', ')}.`);
} finally {
  await sequelize.close();
}
