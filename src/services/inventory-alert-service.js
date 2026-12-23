import { InventoryAlertDataRepository } from '../repositories/inventory-alert-data-repository.js';
const dataRepository = new InventoryAlertDataRepository();

export function createInventoryAlertService({
  balanceModel = InventoryAlertDataRepository.models.InventoryBalance,
  reorderSettingModel = InventoryAlertDataRepository.models.InventoryReorderSetting,
  warehouseModel = InventoryAlertDataRepository.models.InventoryWarehouse,
  userModel = InventoryAlertDataRepository.models.User,
  branchAccessModel = InventoryAlertDataRepository.models.UserBranchAccess,
  notificationModel = InventoryAlertDataRepository.models.UserNotification
} = {}) {
  return {
    async notifyPosSaleLowStock({ saleId, items, productsById, warehouseId, locationId, transaction }) {
      if (!warehouseId || !locationId || !items.length) return [];
      const warehouse = await dataRepository.notifyPosSaleLowStockInventoryWarehouseFindByPk(warehouseModel, warehouseId, transaction);
      if (!warehouse?.branchId) return [];

      const quantityByProduct = new Map();
      for (const item of items) {
        quantityByProduct.set(item.productId, (quantityByProduct.get(item.productId) ?? 0) + item.quantity);
      }
      const lowStockItems = [];
      for (const [productId, soldQuantity] of quantityByProduct) {
        const [balance, setting] = await Promise.all([
          dataRepository.notifyPosSaleLowStockInventoryBalanceFindOne(balanceModel, productId, locationId, transaction),
          dataRepository.notifyPosSaleLowStockInventoryReorderSettingFindOne(reorderSettingModel, warehouseId, productId, transaction)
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
        dataRepository.notifyPosSaleLowStockUserBranchAccessFindAll(branchAccessModel, warehouse, transaction),
        dataRepository.notifyPosSaleLowStockUserFindAll(userModel, transaction)
      ]);
      const candidateIds = [...new Set([
        ...assignments.map((assignment) => assignment.userId),
        ...admins.map((admin) => admin.id)
      ])];
      if (!candidateIds.length) return lowStockItems;
      const recipients = await dataRepository.notifyPosSaleLowStockUserFindAll2(userModel, candidateIds, transaction);
      const names = lowStockItems.map((item) => item.name).slice(0, 3).join(', ');
      const suffix = lowStockItems.length > 3 ? ` dan ${lowStockItems.length - 3} produk lainnya` : '';
      for (const recipient of recipients) {
        await dataRepository.notifyPosSaleLowStockUserNotificationCreate(notificationModel, recipient, names, suffix, saleId, warehouseId, lowStockItems, transaction);
      }
      return lowStockItems;
    }
  };
}

export const inventoryAlertService = createInventoryAlertService();
