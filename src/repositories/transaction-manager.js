import { sequelize } from '../config/database.js';
/**
 * Runs a unit of work in one database transaction. Sequelize commits when the callback resolves and rolls back
 * when it throws, so every repository call that receives the `transaction` argument succeeds or fails together.
 * Services use this instead of touching Sequelize; repositories receive the transaction as their last argument.
 */
export class TransactionManager {
  constructor(db = sequelize) {
    this.db = db;
  }
  run(work) {
    return this.db.transaction(work);
  }
}
export const transactions = new TransactionManager();
