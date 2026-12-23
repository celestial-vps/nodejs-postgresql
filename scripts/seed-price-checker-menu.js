import { sequelize } from '../src/config/database.js';

// Counter staff need the price checker too, so it is granted to every active role that sells at the counter.
const ROLE_CODES = ['admin', 'kasir', 'cashier', 'salesman'];

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const [roles] = await sequelize.query('SELECT id, code FROM user_roles WHERE code IN (:codes) AND active = true',
      { replacements: { codes: ROLE_CODES }, transaction });
    if (!roles.length) throw new Error('Role admin/kasir/salesman aktif tidak ditemukan. Jalankan db:seed-roles terlebih dahulu.');
    await sequelize.query(`INSERT INTO navigation_menus
      (menu_key,label,path,icon,group_key,group_label,group_order,sort_order,collapsible,active,updated_at)
      VALUES ('admin.sales-operations.price-checker','Cek Harga','/price-checker','H','admin.sales-operations','PENJUALAN & KASIR',11,7,true,true,now())
      ON CONFLICT(menu_key) DO UPDATE SET label=EXCLUDED.label,path=EXCLUDED.path,icon=EXCLUDED.icon,
      group_key=EXCLUDED.group_key,group_label=EXCLUDED.group_label,group_order=EXCLUDED.group_order,
      sort_order=EXCLUDED.sort_order,active=true,updated_at=now()`, { transaction });
    for (const role of roles) {
      await sequelize.query(`INSERT INTO role_navigation_menus(role_id,menu_key,allow_read,allow_create,allow_update,allow_delete)
        VALUES(:roleId,'admin.sales-operations.price-checker',true,false,false,false)
        ON CONFLICT(role_id,menu_key) DO UPDATE SET allow_read=true,allow_create=false,allow_update=false,allow_delete=false`,
      { replacements: { roleId: role.id }, transaction });
    }
    console.info(`Menu Cek Harga tersedia untuk role: ${roles.map((role) => role.code).join(', ')}.`);
  });
} finally { await sequelize.close(); }
