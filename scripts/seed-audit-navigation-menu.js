import { sequelize } from '../src/config/database.js';

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query(
      "SELECT id FROM user_roles WHERE code = 'admin' AND active = true LIMIT 1",
      { transaction },
    );
    if (!roles.length) throw new Error('Role admin aktif tidak ditemukan. Jalankan db:seed-roles terlebih dahulu.');

    await sequelize.query(`
      INSERT INTO navigation_menus
        (menu_key, label, path, icon, group_key, group_label, group_order, sort_order, collapsible, active, updated_at)
      VALUES ('admin.governance.audit-logs', 'Log Audit Aplikasi', '/admin/audit-logs', '≡',
        'admin.governance', 'KUALITAS & IMPOR', 13, 1, false, true, now())
      ON CONFLICT (menu_key) DO UPDATE SET
        label = EXCLUDED.label, path = EXCLUDED.path, icon = EXCLUDED.icon,
        group_key = EXCLUDED.group_key, group_label = EXCLUDED.group_label,
        group_order = EXCLUDED.group_order, sort_order = EXCLUDED.sort_order,
        active = true, updated_at = now()
    `, { transaction });
    await sequelize.query(`
      INSERT INTO role_navigation_menus
        (role_id, menu_key, allow_read, allow_create, allow_update, allow_delete)
      VALUES (:roleId, 'admin.governance.audit-logs', true, true, true, true)
      ON CONFLICT (role_id, menu_key) DO UPDATE SET
        allow_read = true, allow_create = true, allow_update = true, allow_delete = true
    `, { replacements: { roleId: roles[0].id }, transaction });
  });
  console.info('Menu Log Audit Aplikasi tersedia untuk administrator. Assignment role lain tidak diubah.');
} finally {
  await sequelize.close();
}
