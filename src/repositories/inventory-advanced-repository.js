import { Op, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryBalance, InventoryLocation, InventoryWarehouse } from '../config/models.js';
import { decimalSubtract } from './model-rows.js';

/**
 * Data access of inventory-advanced-service.js. Methods are named after the service method that uses them.
 */
export class InventoryAdvancedRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /**
   * Available quantity (on hand minus reserved) of one item per active warehouse, counting only active storage and
   * bin locations; `warehouseId` narrows it to one warehouse. Ordered by warehouse name.
   */
  async statement(params = {}, transaction = undefined) {
    const rows = await InventoryBalance.findAll({
      attributes: [
        [col('location->warehouse.id'), 'warehouseId'],
        [col('location->warehouse.code'), 'warehouseCode'],
        [col('location->warehouse.name'), 'warehouseName'],
        [fn('SUM', col('InventoryBalance.on_hand')), 'onHand'],
        [fn('SUM', col('InventoryBalance.reserved')), 'reserved']
      ],
      include: [{
        model: InventoryLocation, as: 'location', attributes: [], required: true,
        where: { active: true, locationType: ['storage', 'bin'] },
        include: [{
          model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
          where: { active: true, ...(params.warehouseId ? { id: params.warehouseId } : {}) }
        }]
      }],
      // COALESCE(product_id, raw_material_id) = itemId
      where: {
        itemType: params.itemType,
        [Op.or]: [{ productId: params.itemId }, { productId: null, rawMaterialId: params.itemId }]
      },
      group: ['location->warehouse.id', 'location->warehouse.code', 'location->warehouse.name'],
      order: [[col('location->warehouse.name'), 'ASC']],
      raw: true,
      transaction
    });
    return rows.map(({ onHand, reserved, ...row }) => ({ ...row, available: decimalSubtract(onHand, reserved) }));
  }
}
