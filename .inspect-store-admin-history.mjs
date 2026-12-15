import { sequelize } from './src/config/database.js';
import { QueryTypes } from 'sequelize';
try {
  const rows = await sequelize.query(`SELECT u.name, count(h.id)::int AS history_count, max(h.created_at) AS latest_entry FROM users u LEFT JOIN user_branch_access_history h ON h.target_user_id=u.id WHERE u.name='Store Administrator' GROUP BY u.id,u.name`, { type: QueryTypes.SELECT });
  console.log(JSON.stringify(rows));
} finally { await sequelize.close(); }
