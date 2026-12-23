import { randomUUID } from 'node:crypto';
import { UniqueConstraintError, Op } from 'sequelize';
import { UnitOfMeasure, UnitConversion, Product, ProductUnitConversion } from '../config/models.js';
/**
 * Sequelize model code of product-unit-conversion-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ProductUnitConversionDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Product, ProductUnitConversion };
  requireProductProductFindByPk(productModel, productId) {
    return productModel.findByPk(productId);
  }
  listProductUnitConversionFindAll(conversionModel, productId) {
    return conversionModel.findAll({
        where: { productId, active: true },
        order: [['unitName', 'ASC'], ['id', 'ASC']]
      });
  }
  createProductUnitConversionCreate(conversionModel, productId, unitName, input) {
    return conversionModel.create({ id: randomUUID(), productId, unitName, baseQuantity: input.baseQuantity });
  }
  createCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  deactivateProductUnitConversionFindOne(conversionModel, conversionId, productId) {
    return conversionModel.findOne({ where: { id: conversionId, productId, active: true } });
  }
  listForProductIdsProductFindAll(productModel, productIds) {
    return productModel.findAll({
        where: { id: { [Op.in]: productIds } },
        attributes: ['id', 'unit'],
        raw: true
      });
  }
  listForProductIdsProductUnitConversionFindAll(conversionModel, productIds) {
    return conversionModel.findAll({
        where: { productId: { [Op.in]: productIds }, active: true },
        order: [['unitName', 'ASC'], ['id', 'ASC']]
      });
  }
  listForProductIdsUnitOfMeasureFindAll(baseCodes) {
    return UnitOfMeasure.findAll({
        where: { code: { [Op.in]: baseCodes }, active: true },
        attributes: ['id', 'code'],
        raw: true
      });
  }
  listForProductIdsUnitConversionFindAll(baseUnitIds) {
    return UnitConversion.findAll({
        where: { toUnitId: { [Op.in]: baseUnitIds } },
        raw: true
      });
  }
  listForProductIdsUnitOfMeasureFindAll2(relatedUnitIds) {
    return UnitOfMeasure.findAll({
        where: { id: { [Op.in]: relatedUnitIds }, active: true },
        attributes: ['id', 'code', 'name'],
        raw: true
      });
  }
}
