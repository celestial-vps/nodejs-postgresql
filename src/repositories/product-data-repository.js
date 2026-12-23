import { Op, UniqueConstraintError } from 'sequelize';
import { Product, ProductBarcodeAlias, ProductVariant } from '../config/models.js';
/**
 * Sequelize model code of product-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ProductDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { ProductBarcodeAlias, ProductVariant };
  listProductDataQualityCondition() {
    return {
        active: true,
        [Op.or]: [
          { imageUrl: null }, { category: null }, { category: '' },
          { description: null }, { description: '' }, { unit: null }, { unit: '' }
        ]
      };
  }
  listProductDataQualityProductFindAndCountAll(where, limit, page) {
    return Product.findAndCountAll({
        where, attributes: ['id', 'name', 'sku', 'category', 'description', 'imageUrl', 'unit'],
        order: [['name', 'ASC']], limit, offset: (page - 1) * limit
      });
  }
  listProductBarcodeAliasesProductBarcodeAliasFindAll(barcodeAliasModel, productId) {
    return barcodeAliasModel.findAll({
        where: { productId, active: true },
        order: [['barcode', 'ASC']]
      });
  }
  createProductBarcodeAliasProductBarcodeAliasFindOne(barcodeAliasModel, input) {
    return barcodeAliasModel.findOne({
        where: { barcode: input.barcode, active: true }
      });
  }
  createProductBarcodeAliasProductBarcodeAliasCreate(barcodeAliasModel, productId, input, actorId) {
    return barcodeAliasModel.create({
          productId,
          barcode: input.barcode,
          label: input.label ?? null,
          createdBy: actorId
        });
  }
  createProductBarcodeAliasCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  deactivateProductBarcodeAliasProductBarcodeAliasFindOne(barcodeAliasModel, aliasId, productId) {
    return barcodeAliasModel.findOne({
        where: { id: aliasId, productId, active: true }
      });
  }
  createProductProductBarcodeAliasFindOne(barcodeAliasModel, values) {
    return barcodeAliasModel.findOne({ where: { barcode: values.barcode, active: true } });
  }
  createProductCondition(error) {
    return error instanceof UniqueConstraintError &&
            ['products_parent_variant_attributes_unique', 'product_variants_product_attributes_unique'].includes(error.original?.constraint);
  }
  updateProductCondition(error) {
    return error instanceof UniqueConstraintError &&
            ['products_parent_variant_attributes_unique', 'product_variants_product_attributes_unique'].includes(error.original?.constraint);
  }
}
