import { Op } from 'sequelize';
import {
  InventoryBalance,
  InventoryReorderSetting,
  InventoryWarehouse,
  User,
  UserBranchAccess,
  UserNotification
} from '../config/models.js';

export function createInventoryAlertService({
  balanceModel = InventoryBalance,
  reorderSettingModel = InventoryReorderSetting,
  warehouseModel = InventoryWarehouse,
  userModel = User,
  branchAccessModel = UserBranchAccess,
  notificationModel = UserNotification
} = {}) {
  return {
    async notifyPosSaleLowStock({ saleId, items, productsById, warehouseId, locationId, transaction }) {
      if (!warehouseId || !locationId || !items.length) return [];
      const warehouse = await warehouseModel.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
      if (!warehouse?.branchId) return [];

      const quantityByProduct = new Map();
      for (const item of items) {
        quantityByProduct.set(item.productId, (quantityByProduct.get(item.productId) ?? 0) + item.quantity);
      }
      const lowStockItems = [];
      for (const [productId, soldQuantity] of quantityByProduct) {
        const [balance, setting] = await Promise.all([
          balanceModel.findOne({
            where: { itemType: 'product', productId, locationId },
            attributes: ['onHand'],
            transaction
          }),
          reorderSettingModel.findOne({
            where: { warehouseId, itemType: 'product', productId, rawMaterialId: null },
            attributes: ['reorderPoint'],
            transaction
          })
        ]);
        const product = productsById.get(productId);
        const onHand = Number(balance?.onHand ?? 0);
        const reorderPoint = Number(setting?.reorderPoint ?? product?.minStock ?? 0);
        if (onHand <= reorderPoint && onHand + soldQuantity > reorderPoint) {
          lowStockItems.push({
            productId,
            sku: product?.sku ?? productId,
            name: product?.name ?? productId,
            onHand,
            reorderPoint
          });
        }
      }
      if (!lowStockItems.length) return [];

      const [assignments, admins] = await Promise.all([
        branchAccessModel.findAll({
          where: { branchId: warehouse.branchId },
          attributes: ['userId'],
          transaction
        }),
        userModel.findAll({
          where: { active: true, role: 'admin' },
          attributes: ['id'],
          transaction
        })
      ]);
      const candidateIds = [...new Set([
        ...assignments.map((assignment) => assignment.userId),
        ...admins.map((admin) => admin.id)
      ])];
      if (!candidateIds.length) return lowStockItems;
      const recipients = await userModel.findAll({
        where: { id: { [Op.in]: candidateIds }, active: true },
        attributes: ['id'],
        transaction
      });
      const names = lowStockItems.map((item) => item.name).slice(0, 3).join(', ');
      const suffix = lowStockItems.length > 3 ? ` dan ${lowStockItems.length - 3} produk lainnya` : '';
      for (const recipient of recipients) {
        await notificationModel.create({
          userId: recipient.id,
          category: 'stock',
          title: 'Stok mencapai batas minimum',
          body: `Stok ${names}${suffix} mencapai batas minimum setelah transaksi ${saleId}.`,
          data: { saleId, warehouseId, items: lowStockItems }
        }, { transaction });
      }
      return lowStockItems;
    }
  };
}

export const inventoryAlertService = createInventoryAlertService();
