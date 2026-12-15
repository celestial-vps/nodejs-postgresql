import { sequelize } from '../src/config/database.js';
import { HRShiftTemplate } from '../src/config/models.js';

const shifts = [
  { name: 'Kantor 24 Jam - Pagi (07.00-15.00)', startTime: '07:00:00', endTime: '15:00:00' },
  { name: 'Kantor 24 Jam - Sore (15.00-23.00)', startTime: '15:00:00', endTime: '23:00:00' },
  { name: 'Kantor 24 Jam - Malam (23.00-07.00)', startTime: '23:00:00', endTime: '07:00:00' }
];

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    for (const shift of shifts) {
      const [record, created] = await HRShiftTemplate.findOrCreate({
        where: { name: shift.name },
        defaults: { ...shift, breakMinutes: 60, graceMinutes: 10, active: true },
        transaction
      });
      if (!created) await record.update({ ...shift, breakMinutes: 60, graceMinutes: 10, active: true }, { transaction });
    }
  });
  console.info(`Seeded ${shifts.length} office shifts covering 24 hours.`);
} finally {
  await sequelize.close();
}
