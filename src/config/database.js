import { Sequelize } from 'sequelize';
import { config } from './env.js';
import { logger } from './logger.js';
import { withSafeEmptyInLists } from '../utils/sql-replacements.js';

const options = {
  logging: config.NODE_ENV === 'production'
    ? false
    : (message) => logger.debug({ sql: message }, 'database query'),
  pool: {
    max: config.DB_POOL_MAX,
    min: config.DB_POOL_MIN,
    acquire: config.DB_POOL_ACQUIRE_MS,
    idle: config.DB_POOL_IDLE_MS
  },
  dialectOptions: config.DB_STATEMENT_TIMEOUT_MS > 0
    ? { statement_timeout: config.DB_STATEMENT_TIMEOUT_MS }
    : {},
  retry: { max: 2 }
};

export const sequelize = typeof config.databaseConfig === 'string'
  ? new Sequelize(config.databaseConfig, options)
  : new Sequelize(
      config.databaseConfig.database,
      config.databaseConfig.username,
      config.databaseConfig.password,
      {
        ...options,
        dialect: config.databaseConfig.dialect,
        host: config.databaseConfig.host,
        port: config.databaseConfig.port
      }
    );
// Raw queries with `IN (:list)` would fail on an empty list; see withSafeEmptyInLists.
const runQuery = sequelize.query.bind(sequelize);
sequelize.query = (sql, options) => runQuery(sql, withSafeEmptyInLists(sql, options));
