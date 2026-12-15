import { sequelize } from '../src/config/database.js';
import { seedUnitCatalog } from './seed-unit-catalog.js';
import '../src/config/models.js';

try {
  await sequelize.authenticate();
  const result = await sequelize.transaction((transaction) => seedUnitCatalog(transaction));
  console.info(`Seed satuan selesai: ${result.unitsAdded} satuan baru dan ${result.conversionsAdded} konversi baru.`);
} finally {
  await sequelize.close();
}
