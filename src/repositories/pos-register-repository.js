import { QueryTypes, col } from 'sequelize';
import { sequelize } from '../config/database.js';
import { StoreBranch, PosRegister, PosRegisterUserPreference, PosRegisterFavoriteProduct, PosRegisterFavoriteCategory } from '../config/models.js';
import { updateReturning, fromJsonText, insertReturning, upsertReturning } from './model-rows.js';
/**
 * SQL of pos-register-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class PosRegisterRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  getRegister(params = {}, transaction = undefined) {
    return PosRegister.findAll({
      attributes: ['id', 'branchId', 'code', 'name', 'metadata', 'active', [col('branch.active'), 'branchActive']],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }],
      where: { id: params.registerId },
      raw: true,
      transaction
    });
  }
  assertBranchExists(params = {}, transaction = undefined) {
    return StoreBranch.findAll({ attributes: ['id', 'active'], where: { id: params.branchId }, raw: true, transaction });
  }
  createRegister(params = {}, transaction = undefined) {
    return insertReturning(PosRegister, { id: params.id, branchId: params.branchId, code: params.code, name: params.name, metadata: fromJsonText(params.metadata), createdBy: params.actorId, updatedBy: params.actorId }, { transaction }, ['id', 'branchId', 'code', 'name', 'metadata', 'active', 'createdAt', 'updatedAt']);
  }
  updateRegister(params = {}, transaction = undefined) {
    return updateReturning(PosRegister, { branchId: params.branchId, code: params.code, name: params.name, metadata: fromJsonText(params.metadata), updatedBy: params.actorId }, { where: { id: params.registerId }, transaction }, ['id', 'branchId', 'code', 'name', 'metadata', 'active', 'createdAt', 'updatedAt']);
  }
  deactivateRegister(params = {}, transaction = undefined) {
    return updateReturning(PosRegister, { active: false, updatedBy: params.actorId }, { where: { id: params.registerId }, transaction }, ['id', 'branchId', 'code', 'name', 'metadata', 'active', 'createdAt', 'updatedAt']);
  }
  getPreferences(params = {}, transaction = undefined) {
    return PosRegisterUserPreference.findAll({ attributes: ['preferences', 'updatedAt'], where: { registerId: params.registerId, userId: params.userId }, raw: true, transaction });
  }
  updatePreferences(params = {}, transaction = undefined) {
    return upsertReturning(PosRegisterUserPreference, { registerId: params.registerId, userId: params.userId, preferences: fromJsonText(params.preferences) }, ['registerId', 'userId'], ['preferences'], { transaction }, ['preferences', 'updatedAt']);
  }
  updatePeripherals(params = {}, transaction = undefined) {
    return PosRegister.update({ metadata: fromJsonText(params.metadata), updatedBy: params.actorId }, { where: { id: params.registerId }, transaction }).then(([count]) => [[], { rowCount: count }]);
  }
  peripheralHeartbeat(params = {}, transaction = undefined) {
    return PosRegister.update({ metadata: fromJsonText(params.metadata) }, { where: { id: params.registerId }, transaction }).then(([count]) => [[], { rowCount: count }]);
  }
  getFavoritesPosRegisterFavoriteProducts(params = {}, transaction = undefined) {
    return PosRegisterFavoriteProduct.findAll({ attributes: [['product_id', 'id']], where: { registerId: params.registerId, userId: params.userId }, order: [['createdAt', 'ASC'], ['productId', 'ASC']], raw: true, transaction });
  }
  getFavoritesPosRegisterFavoriteCategories(params = {}, transaction = undefined) {
    return PosRegisterFavoriteCategory.findAll({ attributes: [['category_id', 'id']], where: { registerId: params.registerId, userId: params.userId }, order: [['createdAt', 'ASC'], ['categoryId', 'ASC']], raw: true, transaction });
  }
  updateFavoritesDeletePosRegisterFavoriteProducts(params = {}, transaction = undefined) {
    return PosRegisterFavoriteProduct.destroy({ where: { registerId: params.registerId, userId: params.userId }, transaction });
  }
  updateFavoritesDeletePosRegisterFavoriteCategories(params = {}, transaction = undefined) {
    return PosRegisterFavoriteCategory.destroy({ where: { registerId: params.registerId, userId: params.userId }, transaction });
  }
  statementInsertPosRegisterFavoriteProducts(params = {}, transaction = undefined) {
    return PosRegisterFavoriteProduct.create({ registerId: params.registerId, userId: params.userId, productId: params.favoriteId }, { transaction });
  }
  statementInsertPosRegisterFavoriteCategories(params = {}, transaction = undefined) {
    return PosRegisterFavoriteCategory.create({ registerId: params.registerId, userId: params.userId, categoryId: params.favoriteId }, { transaction });
  }
  /** Active rows among `ids` in the given table (products or product categories, chosen by the service). */
  assertReferencesExist(fragments, params = {}, transaction = undefined) {
    const model = Object.values(sequelize.models).find((candidate) => candidate.getTableName() === fragments[0]);
    if (!model) throw new Error(`No model for table ${fragments[0]}`);
    return model.findAll({ attributes: ['id'], where: { id: params.ids, active: true }, raw: true, transaction });
  }
  listRegisters(fragments, params = {}, transaction = undefined) {
    return this.db.query(`SELECT r.id, r.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
                r.code, r.name, r.metadata, r.active, r.created_at AS "createdAt",
                r.updated_at AS "updatedAt"
         FROM pos_registers r JOIN store_branches b ON b.id = r.branch_id
         WHERE (CAST(:isAdmin AS boolean) OR (r.active = true AND b.active = true))
           ${fragments[0]}
         ORDER BY b.code, r.code`, { replacements: params, type: QueryTypes.SELECT, transaction });
  }
}
