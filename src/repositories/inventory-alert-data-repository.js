import { Op } from 'sequelize';
import { InventoryBalance, InventoryReorderSetting, InventoryWarehouse, User, UserBranchAccess, UserNotification } from '../config/models.js';
/**
 * Sequelize model code of inventory-alert-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryAlertDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { InventoryBalance, InventoryReorderSetting, InventoryWarehouse, User, UserBranchAccess, UserNotification };
  notifyPosSaleLowStockInventoryWarehouseFindByPk(warehouseModel, warehouseId, transaction) {
    return warehouseModel.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
  }
  notifyPosSaleLowStockInventoryBalanceFindOne(balanceModel, productId, locationId, transaction) {
    return balanceModel.findOne({
            where: { itemType: 'product', productId, locationId },
            attributes: ['onHand'],
            transaction
          });
  }
  notifyPosSaleLowStockInventoryReorderSettingFindOne(reorderSettingModel, warehouseId, productId, transaction) {
    return reorderSettingModel.findOne({
            where: { warehouseId, itemType: 'product', productId, rawMaterialId: null },
            attributes: ['reorderPoint'],
            transaction
          });
  }
  notifyPosSaleLowStockUserBranchAccessFindAll(branchAccessModel, warehouse, transaction) {
    return branchAccessModel.findAll({
          where: { branchId: warehouse.branchId },
          attributes: ['userId'],
          transaction
        });
  }
  notifyPosSaleLowStockUserFindAll(userModel, transaction) {
    return userModel.findAll({
          where: { active: true, role: 'admin' },
          attributes: ['id'],
          transaction
        });
  }
  notifyPosSaleLowStockUserFindAll2(userModel, candidateIds, transaction) {
    return userModel.findAll({
        where: { id: { [Op.in]: candidateIds }, active: true },
        attributes: ['id'],
        transaction
      });
  }
  notifyPosSaleLowStockUserNotificationCreate(notificationModel, recipient, names, suffix, saleId, warehouseId, lowStockItems, transaction) {
    return notificationModel.create({
          userId: recipient.id,
          category: 'stock',
          title: 'Stok mencapai batas minimum',
          body: `Stok ${names}${suffix} mencapai batas minimum setelah transaksi ${saleId}.`,
          data: { saleId, warehouseId, items: lowStockItems }
        }, { transaction });
  }
}
