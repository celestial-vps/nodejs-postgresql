import { Sequelize } from 'sequelize';
import { config } from './env.js';
import { logger } from './logger.js';

const options = {
  logging: (message) => logger.debug({ sql: message }, 'database query'),
  pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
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
