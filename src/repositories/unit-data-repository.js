import { UnitOfMeasure, UnitConversion } from '../config/models.js';
import { randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
/**
 * Sequelize model code of unit-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class UnitDataRepository {
  listUnitOfMeasureFindAll() {
    return UnitOfMeasure.findAll({ order: [['dimension', 'ASC'], ['name', 'ASC']] });
  }
  createUnitOfMeasureCreate(input) {
    return UnitOfMeasure.create({ id: randomUUID(), ...input, code: input.code.trim().toLowerCase(), name: input.name.trim(), dimension: input.dimension.trim().toLowerCase() });
  }
  createCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  updateUnitOfMeasureFindByPk(id) {
    return UnitOfMeasure.findByPk(id);
  }
  updateCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  deactivateUnitOfMeasureFindByPk(id) {
    return UnitOfMeasure.findByPk(id);
  }
  listConversionsUnitConversionFindAll() {
    return UnitConversion.findAll({ order: [['createdAt', 'DESC']] });
  }
  listConversionsUnitOfMeasureFindAll(ids) {
    return UnitOfMeasure.findAll({ where: { id: ids } });
  }
  createConversionUnitOfMeasureFindByPk(input) {
    return UnitOfMeasure.findByPk(input.fromUnitId);
  }
  createConversionUnitOfMeasureFindByPk2(input) {
    return UnitOfMeasure.findByPk(input.toUnitId);
  }
  createConversionUnitConversionCreate(input) {
    return UnitConversion.create({ id: randomUUID(), ...input });
  }
  createConversionCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  deleteConversionUnitConversionFindByPk(id) {
    return UnitConversion.findByPk(id);
  }
}
