import { Op } from 'sequelize';
import { InventoryWarehouse, StoreBranch, UserBranchAccess, Sale } from '../config/models.js';
/**
 * Sequelize model code of branch-access-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchAccessDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { InventoryWarehouse, StoreBranch, UserBranchAccess, Sale };
  listUserBranchIdsUserBranchAccessFindAll(assignmentModel, user) {
    return assignmentModel.findAll({
        where: { userId: user.id },
        attributes: ['branchId']
      });
  }
  listUserBranchIdsStoreBranchFindAll(branchModel, branchIds) {
    return branchModel.findAll({
        where: { id: { [Op.in]: branchIds }, active: true },
        attributes: ['id']
      });
  }
  assertUserCanAccessWarehouseUserBranchAccessFindOne(assignmentModel, user, options) {
    return assignmentModel.findOne({
          where: { userId: user.id },
          ...options
        });
  }
  assertUserCanAccessWarehouseInventoryWarehouseFindByPk(warehouseModel, warehouseId, branchModel, options) {
    return warehouseModel.findByPk(warehouseId, {
        attributes: ['id', 'branchId', 'active'],
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'active'] }],
        ...options
      });
  }
  assertUserCanAccessWarehouseUserBranchAccessFindOne2(assignmentModel, user, warehouse, options) {
    return assignmentModel.findOne({
        where: { userId: user.id, branchId: warehouse.branchId },
        ...options
      });
  }
  assertUserCanAccessSaleUserBranchAccessFindOne(assignmentModel, user, options) {
    return assignmentModel.findOne({
          where: { userId: user.id },
          ...options
        });
  }
  assertUserCanAccessSaleSaleFindByPk(saleModel, saleId, options) {
    return saleModel.findByPk(saleId, {
        attributes: ['id', 'warehouseId'],
        ...options
      });
  }
}
