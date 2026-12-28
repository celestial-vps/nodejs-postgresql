import { Sequelize } from 'sequelize';
import { config } from './env.js';
import { logger } from './logger.js';
import { withSafeEmptyInLists } from '../utils/sql-replacements.js';
import { replicaRoutingOptions } from '../utils/read-replica.js';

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

/**
 * Read replicas (DB_READ_HOSTS="host1:5432,host2"), same credentials as the primary. When set, Sequelize keeps a
 * read pool per replica, but queries still go to the primary unless a report opts in (utils/read-replica.js).
 */
function replicationOptions() {
  if (!config.readReplicaHosts.length) return {};
  if (typeof config.databaseConfig === 'string') {
    throw new Error('DB_READ_HOSTS requires the DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DATABASE settings, not DATABASE_URL');
  }
  const { host, port, username, password } = config.databaseConfig;
  return {
    replication: {
      write: { host, port, username, password },
      read: config.readReplicaHosts.map((replica) => ({ host: replica.host, port: replica.port ?? port, username, password }))
    }
  };
}

const replication = replicationOptions();

export const sequelize = typeof config.databaseConfig === 'string'
  ? new Sequelize(config.databaseConfig, options)
  : new Sequelize(
      config.databaseConfig.database,
      config.databaseConfig.username,
      config.databaseConfig.password,
      {
        ...options,
        ...replication,
        dialect: config.databaseConfig.dialect,
        host: config.databaseConfig.host,
        port: config.databaseConfig.port
      }
    );
// Raw queries with `IN (:list)` would fail on an empty list (see withSafeEmptyInLists); every query (model finders
// included) also gets an explicit primary/replica choice (see replicaRoutingOptions).
const runQuery = sequelize.query.bind(sequelize);
sequelize.query = (sql, options) => runQuery(sql, replicaRoutingOptions(withSafeEmptyInLists(sql, options)));
