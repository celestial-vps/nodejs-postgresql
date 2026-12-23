import { Product, StoreShippingZone } from '../config/models.js';
/**
 * Sequelize model code of store-shipping-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class StoreShippingDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Product, StoreShippingZone };
  listZonesStoreShippingZoneFindAll(zoneModel) {
    return zoneModel.findAll({ order: [['postalPrefix', 'ASC'], ['name', 'ASC']] });
  }
  saveZoneStoreShippingZoneFindByPk(zoneModel, id) {
    return zoneModel.findByPk(id);
  }
  saveZoneStoreShippingZoneCreate(zoneModel, input) {
    return zoneModel.create(input);
  }
  quoteStoreShippingZoneFindAll(zoneModel, transaction) {
    return zoneModel.findAll({ where: { active: true }, transaction });
  }
  quoteProductFindAll(productModel, productIds, transaction) {
    return productModel.findAll({ where: { id: productIds }, attributes: ['id', 'active', 'shippingWeightKg'], transaction });
  }
}
