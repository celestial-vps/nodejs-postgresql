import { sequelize } from '../src/config/database.js';
try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query("SELECT id FROM user_roles WHERE code='admin' AND active=true LIMIT 1", { transaction });
    if (!roles.length) throw new Error('Role admin aktif tidak ditemukan. Jalankan db:seed-roles terlebih dahulu.');
    await sequelize.query(`INSERT INTO navigation_menus
      (menu_key,label,path,icon,group_key,group_label,group_order,sort_order,collapsible,active,updated_at)
      VALUES ('admin.accounting.intercompany-eliminations','Eliminasi Antarperusahaan','/admin/accounting/intercompany-eliminations','E','admin.accounting','ACCOUNTING',14,28,true,true,now())
      ON CONFLICT(menu_key) DO UPDATE SET label=EXCLUDED.label,path=EXCLUDED.path,icon=EXCLUDED.icon,
      group_key=EXCLUDED.group_key,group_label=EXCLUDED.group_label,group_order=EXCLUDED.group_order,
      sort_order=EXCLUDED.sort_order,active=true,updated_at=now()`, { transaction });
    await sequelize.query(`INSERT INTO role_navigation_menus(role_id,menu_key,allow_read,allow_create,allow_update,allow_delete)
      VALUES(:roleId,'admin.accounting.intercompany-eliminations',true,true,true,false)
      ON CONFLICT(role_id,menu_key) DO UPDATE SET allow_read=true,allow_create=true,allow_update=true,allow_delete=false`,
    { replacements: { roleId: roles[0].id }, transaction });
  });
  console.info('Menu Eliminasi Antarperusahaan tersedia untuk administrator.');
} finally { await sequelize.close(); }
