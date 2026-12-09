import { InventoryWarehouse, Sale, StoreBranch, UserBranchAccess } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { Op } from 'sequelize';

export function createBranchAccessService({
  warehouseModel = InventoryWarehouse,
  branchModel = StoreBranch,
  assignmentModel = UserBranchAccess,
  saleModel = Sale
} = {}) {
  return {
    async listUserBranchIds(user) {
      const assignments = await assignmentModel.findAll({
        where: { userId: user.id },
        attributes: ['branchId']
      });
      const branchIds = assignments.map((assignment) => assignment.branchId);
      if (!branchIds.length) return user.role === 'admin' ? null : [];
      const activeBranches = await branchModel.findAll({
        where: { id: { [Op.in]: branchIds }, active: true },
        attributes: ['id']
      });
      return activeBranches.map((branch) => branch.id);
    },

    async assertUserCanAccessWarehouse(user, warehouseId, options = {}) {
      if (user.role === 'admin') {
        const assignment = await assignmentModel.findOne({
          where: { userId: user.id },
          ...options
        });
        if (!assignment) return;
      }
      if (!warehouseId) {
        throw new AppError(400, 'WAREHOUSE_REQUIRED', 'Pilih gudang untuk operasi cabang');
      }

      const warehouse = await warehouseModel.findByPk(warehouseId, {
        attributes: ['id', 'branchId', 'active'],
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'active'] }],
        ...options
      });
      if (!warehouse?.active || !warehouse.branch?.active) {
        throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang aktif tidak ditemukan');
      }
      const assignment = await assignmentModel.findOne({
        where: { userId: user.id, branchId: warehouse.branchId },
        ...options
      });
      if (!assignment) {
        throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang gudang ini');
      }
    },

    async assertUserCanAccessSale(user, saleId, options = {}) {
      if (user.role === 'admin') {
        const assignment = await assignmentModel.findOne({
          where: { userId: user.id },
          ...options
        });
        if (!assignment) return;
      }
      const sale = await saleModel.findByPk(saleId, {
        attributes: ['id', 'warehouseId'],
        ...options
      });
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
