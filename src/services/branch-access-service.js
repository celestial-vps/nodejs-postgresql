import { AppError } from '../utils/errors.js';
import { BranchAccessDataRepository } from '../repositories/branch-access-data-repository.js';
const dataRepository = new BranchAccessDataRepository();

export function createBranchAccessService({
  warehouseModel = BranchAccessDataRepository.models.InventoryWarehouse,
  branchModel = BranchAccessDataRepository.models.StoreBranch,
  assignmentModel = BranchAccessDataRepository.models.UserBranchAccess,
  saleModel = BranchAccessDataRepository.models.Sale
} = {}) {
  return {
    async listUserBranchIds(user) {
      const assignments = await dataRepository.listUserBranchIdsUserBranchAccessFindAll(assignmentModel, user);
      const branchIds = assignments.map((assignment) => assignment.branchId);
      if (!branchIds.length) return user.role === 'admin' ? null : [];
      const activeBranches = await dataRepository.listUserBranchIdsStoreBranchFindAll(branchModel, branchIds);
      return activeBranches.map((branch) => branch.id);
    },

    async assertUserCanAccessWarehouse(user, warehouseId, options = {}) {
      if (user.role === 'admin') {
        const assignment = await dataRepository.assertUserCanAccessWarehouseUserBranchAccessFindOne(assignmentModel, user, options);
        if (!assignment) return;
      }
      if (!warehouseId) {
        throw new AppError(400, 'WAREHOUSE_REQUIRED', 'Pilih gudang untuk operasi cabang');
      }

      const warehouse = await dataRepository.assertUserCanAccessWarehouseInventoryWarehouseFindByPk(warehouseModel, warehouseId, branchModel, options);
      if (!warehouse?.active || !warehouse.branch?.active) {
        throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      }
      const assignment = await dataRepository.assertUserCanAccessWarehouseUserBranchAccessFindOne2(assignmentModel, user, warehouse, options);
      if (!assignment) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang gudang ini');
      }
    },

    async assertUserCanAccessSale(user, saleId, options = {}) {
      if (user.role === 'admin') {
        const assignment = await dataRepository.assertUserCanAccessSaleUserBranchAccessFindOne(assignmentModel, user, options);
        if (!assignment) return;
      }
      const sale = await dataRepository.assertUserCanAccessSaleSaleFindByPk(saleModel, saleId, options);
      if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
      await this.assertUserCanAccessWarehouse(user, sale.warehouseId, options);
    }
  };
}

const branchAccessService = createBranchAccessService();
export const assertUserCanAccessWarehouse = (...args) =>
  branchAccessService.assertUserCanAccessWarehouse(...args);
export const assertUserCanAccessSale = (...args) =>
  branchAccessService.assertUserCanAccessSale(...args);
export const listUserBranchIds = (...args) =>
  branchAccessService.listUserBranchIds(...args);
