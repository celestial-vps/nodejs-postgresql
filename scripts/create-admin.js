import { config } from '../src/config/env.js';
import { sequelize } from '../src/config/database.js';
import { createUser } from '../src/services/user-service.js';
import '../src/config/models.js';

try {
  if (!config.ADMIN_PASSWORD || config.ADMIN_PASSWORD.length < 12) {
    throw new Error('Set ADMIN_PASSWORD to a one-time password of at least 12 characters');
  }
  await sequelize.authenticate();
  const user = await createUser({
    name: config.ADMIN_NAME,
    email: config.ADMIN_EMAIL.toLowerCase(),
    password: config.ADMIN_PASSWORD,
    role: 'admin',
    active: true
  });
  console.info(`Created initial administrator ${user.email}`);
} finally {
  await sequelize.close();
}
