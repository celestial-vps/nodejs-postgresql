import { sequelize } from '../src/config/database.js';

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query("SELECT id FROM user_roles WHERE code='admin' AND active=true LIMIT 1", { transaction });
    if (!roles.length) throw new Error('Role admin aktif tidak ditemukan. Jalankan db:seed-roles terlebih dahulu.');
    const [groups] = await sequelize.query(
      "SELECT group_key, group_label, group_order FROM navigation_menus WHERE path = '/admin/accounting/tax' LIMIT 1", { transaction });
    const group = groups[0] ?? { group_key: 'admin.accounting', group_label: 'ACCOUNTING', group_order: 14 };
    await sequelize.query(`INSERT INTO navigation_menus
      (menu_key,label,path,icon,group_key,group_label,group_order,sort_order,collapsible,active,updated_at)
      VALUES ('admin.accounting.payables-aging','Aging Utang Usaha','/admin/accounting/payables-aging','⏳',:groupKey,:groupLabel,:groupOrder,110,true,true,now())
      ON CONFLICT(menu_key) DO UPDATE SET label=EXCLUDED.label,path=EXCLUDED.path,icon=EXCLUDED.icon,
      group_key=EXCLUDED.group_key,group_label=EXCLUDED.group_label,group_order=EXCLUDED.group_order,
      sort_order=EXCLUDED.sort_order,active=true,updated_at=now()`,
    { replacements: { groupKey: group.group_key, groupLabel: group.group_label, groupOrder: group.group_order }, transaction });
    await sequelize.query(`INSERT INTO role_navigation_menus(role_id,menu_key,allow_read,allow_create,allow_update,allow_delete)
      VALUES(:roleId,'admin.accounting.payables-aging',true,false,false,false)
      ON CONFLICT(role_id,menu_key) DO UPDATE SET allow_read=true,allow_create=false,allow_update=false,allow_delete=false`,
    { replacements: { roleId: roles[0].id }, transaction });
  });
  console.info('Menu Aging Utang Usaha tersedia untuk administrator.');
} finally { await sequelize.close(); }
