import { sequelize } from '../config/database.js';
/** Connectivity check of the primary database, used by the operations status page. */
export class DatabaseHealthRepository {
  authenticate() {
    return sequelize.authenticate();
  }
}
