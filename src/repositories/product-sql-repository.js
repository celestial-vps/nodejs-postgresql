import { sequelize } from '../config/database.js';
/**
 * SQL of product-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class ProductSqlRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  updateProduct(params = {}, transaction = undefined) {
    return this.db.query(`SELECT set_config('app.actor_id',:actor,true)`, { replacements: params, transaction });
  }
  replaceProductImage(params = {}, transaction = undefined) {
    return this.db.query(`SELECT set_config('app.actor_id',:actor,true)`, { replacements: params, transaction });
  }
}
