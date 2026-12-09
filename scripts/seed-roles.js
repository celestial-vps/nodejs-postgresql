import bcrypt from 'bcryptjs';
import { sequelize } from '../src/config/database.js';
import { User, UserRole } from '../src/config/models.js';
import { config } from '../src/config/env.js';

const roles = [
  { id: '6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7d', code: 'admin', name: 'Administrator', active: true },
  { id: '6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7e', code: 'kasir', name: 'Kasir', active: true },
  { id: '6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7f', code: 'salesman', name: 'Salesman', active: true },
  { id: '6350e9fd-1eaf-4a8f-b9cd-1a0847c14e80', code: 'customer', name: 'Customer', active: true },
  { id: '6350e9fd-1eaf-4a8f-b9cd-1a0847c14e81', code: 'supplier', name: 'Supplier', active: true }
];

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    for (const role of roles) {
      const [roleRecord] = await UserRole.findOrCreate({
        where: { code: role.code },
        defaults: role,
        transaction
      });
      if (['salesman', 'customer', 'supplier'].includes(role.code) && !roleRecord.active) {
        await roleRecord.update({ active: true }, { transaction });
      }
      await User.update(
        { roleId: roleRecord.id },
        { where: { role: role.code, roleId: null }, transaction }
      );
    }

    if (config.ADMIN_PASSWORD) {
      const adminRole = await UserRole.findOne({ where: { code: 'admin' }, transaction });
      const [admin, created] = await User.findOrCreate({
        where: { email: config.ADMIN_EMAIL.toLowerCase() },
        defaults: {
          name: config.ADMIN_NAME,
          email: config.ADMIN_EMAIL.toLowerCase(),
          passwordHash: await bcrypt.hash(config.ADMIN_PASSWORD, 12),
          role: 'admin',
          roleId: adminRole.id,
          active: true
        },
        transaction
      });
      if (!created) {
        await admin.update({ role: 'admin', roleId: adminRole.id, active: true }, { transaction });
      }
      console.info(`${created ? 'Created' : 'Confirmed'} administrator ${admin.email}`);
    }
  });
  console.info('User roles seeded: admin, kasir, salesman, customer, supplier');
} finally {
  await sequelize.close();
}
