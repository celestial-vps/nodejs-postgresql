import { col } from 'sequelize';
import { sequelize } from '../config/database.js';
import { CustomFieldDefinition, BranchFeatureFlag, CustomFieldValue, SchemaMigration, StoreBranch, UserBranchAccess } from '../config/models.js';
import { fromJsonText, insertReturning, upsertReturning } from './model-rows.js';
/**
 * SQL of platform-governance-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class PlatformGovernanceRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  listFeatureFlags(params = {}, transaction = undefined) {
    return BranchFeatureFlag.findAll({
      attributes: ['id', 'branchId', [col('branch.code'), 'branchCode'], [col('branch.name'), 'branchName'], 'featureKey', 'enabled', 'rolloutPercent', 'notes', 'updatedAt'],
      include: [{ model: StoreBranch, as: 'branch', attributes: [], required: true }],
      where: params.branchId == null ? {} : { branchId: params.branchId },
      order: [[col('branch.code'), 'ASC'], ['featureKey', 'ASC']],
      raw: true,
      transaction
    });
  }
  setFeatureFlag(params = {}, transaction = undefined) {
    return upsertReturning(BranchFeatureFlag, { id: params.id, branchId: params.branchId, featureKey: params.featureKey, enabled: params.enabled, rolloutPercent: params.rolloutPercent, notes: params.notes, updatedBy: params.userId }, ['branchId', 'featureKey'], ['enabled', 'rolloutPercent', 'notes', 'updatedBy'], { transaction }, ['id', 'branchId', 'featureKey', 'enabled', 'rolloutPercent', 'notes', 'updatedAt']);
  }
  /** The flag of a branch, only when the user has access to that branch (otherwise `[]`). */
  async evaluateFeatureFlag(params = {}, transaction = undefined) {
    const access = await UserBranchAccess.count({ where: { userId: params.userId, branchId: params.branchId }, transaction });
    if (!access) return [];
    return BranchFeatureFlag.findAll({
      attributes: ['enabled', 'rolloutPercent'],
      where: { branchId: params.branchId, featureKey: params.featureKey },
      raw: true,
      transaction
    });
  }
  listCustomFields(params = {}, transaction = undefined) {
    return CustomFieldDefinition.findAll({
      attributes: ['id', 'entityType', 'fieldKey', 'label', 'fieldType', 'required', 'options', 'active', 'createdAt'],
      where: params.entityType == null ? {} : { entityType: params.entityType },
      order: [['entityType', 'ASC'], ['label', 'ASC']],
      raw: true,
      transaction
    });
  }
  createCustomField(params = {}, transaction = undefined) {
    return insertReturning(CustomFieldDefinition, { id: params.id, entityType: params.entityType, fieldKey: params.fieldKey, label: params.label, fieldType: params.fieldType, required: params.required, options: fromJsonText(params.options), createdBy: params.userId }, { transaction }, ['id', 'entityType', 'fieldKey', 'label', 'fieldType', 'required', 'options', 'active']);
  }
  /** Active fields of an entity type with the record's value (null when not set). */
  getCustomValues(params = {}, transaction = undefined) {
    return CustomFieldDefinition.findAll({
      attributes: ['fieldKey', 'label', 'fieldType', [col('values.value'), 'value']],
      include: [{ model: CustomFieldValue, as: 'values', attributes: [], required: false, where: { recordId: params.recordId } }],
      where: { entityType: params.entityType, active: true },
      order: [['label', 'ASC']],
      raw: true,
      transaction
    });
  }
  setCustomValues(params = {}, transaction = undefined) {
    return CustomFieldDefinition.findAll({ attributes: ['id', ['field_key', 'field_key'], ['field_type', 'field_type'], 'required', 'options'], where: { entityType: params.entityType, active: true }, raw: true, transaction });
  }
  statement(params = {}, transaction = undefined) {
    return upsertReturning(CustomFieldValue, { fieldId: params.fieldId, recordId: params.recordId, value: fromJsonText(params.value), updatedBy: params.userId }, ['fieldId', 'recordId'], ['value', 'updatedBy'], { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  files(params = {}, transaction = undefined) {
    return SchemaMigration.findAll({ attributes: ['id'], order: [['id', 'ASC']], raw: true, transaction });
  }
  getCustomValues2(fragments, params = {}, transaction = undefined) {
    return this.modelForTable(fragments[0]).findAll({ attributes: ['id'], where: { id: params.recordId }, raw: true, transaction });
  }
  setCustomValues2(fragments, params = {}, transaction = undefined) {
    return this.modelForTable(fragments[0]).findAll({ attributes: ['id'], where: { id: params.recordId }, lock: true, raw: true, transaction });
  }
  /** The model mapped to `table` (the entity table chosen by the service). */
  modelForTable(table) {
    const model = Object.values(sequelize.models).find((candidate) => candidate.getTableName() === table);
    if (!model) throw new Error(`No model for table ${table}`);
    return model;
  }
}
